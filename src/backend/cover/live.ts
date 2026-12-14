// Ports on Forge: Jira and Confluence as the app (acts read «Locum» in history), KVS for absences, cover
// maps, once-keys and CoverEvents. One CoverEvent per key; never a shared list written from a trigger.
import type { CoverEvent, CoverMap, HandoffNote } from '../../shared/types';
import { confluenceApi, enc, jiraApi, keys, kvs, once, release } from '../platform';
import { activeAbsences } from './absences';
import type { ConfluenceComment, ConfluencePage, IssueFacts, Ports } from './ports';

const APP = 'app' as const;
const mem = new Map<string, { at: number; value: unknown }>();

/** Small per-instance cache (Forge reuses warm instances), with a durable KVS copy for slow lookups. */
async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>, durable = false): Promise<T> {
  const hit = mem.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  if (durable) {
    const stored = await kvs.get<{ at: number; value: T }>(`cover:cache:${key}`).catch(() => undefined);
    if (stored && Date.now() - stored.at < ttlMs) {
      mem.set(key, stored);
      return stored.value;
    }
  }
  const value = await load();
  const rec = { at: Date.now(), value };
  mem.set(key, rec);
  if (durable) await kvs.set(`cover:cache:${key}`, rec).catch(() => undefined);
  return value;
}

export const siteBase = () =>
  cached('siteBase', 6 * 3600_000, async () => String((await jiraApi.get(APP, '/rest/api/3/serverInfo')).baseUrl || '').replace(/\/$/, ''), true);

export const approversFieldId = () =>
  cached(
    'approversField',
    6 * 3600_000,
    async () => {
      const fields: any[] = await jiraApi.get(APP, '/rest/api/3/field');
      const hit = fields.find((f) => f.name === 'Approvers' && f.schema?.type === 'array' && /multiuserpicker/.test(String(f.schema?.custom || ''))) ||
        fields.find((f) => f.name === 'Approvers' && f.schema?.type === 'array' && f.schema?.items === 'user');
      return (hit?.id as string | undefined) || '';
    },
    true,
  ).then((x) => x || undefined);

export const appAccounts = () =>
  cached(
    'appAccounts',
    24 * 3600_000,
    async () => {
      const out = new Set<string>();
      const j = await jiraApi.raw(APP, '/rest/api/3/myself');
      if (j.ok && j.body?.accountId) out.add(j.body.accountId);
      const c = await confluenceApi.raw(APP, '/wiki/rest/api/user/current');
      if (c.ok && c.body?.accountId) out.add(c.body.accountId);
      return [...out];
    },
    true,
  );

const names = new Map<string, string>();
export async function userName(accountId: string): Promise<string> {
  if (names.has(accountId)) return names.get(accountId)!;
  const r = await jiraApi.raw(APP, `/rest/api/3/user?accountId=${enc(accountId)}`);
  const name = (r.ok && r.body?.displayName) || 'A colleague';
  names.set(accountId, name);
  return name;
}

const userIds = (v: unknown): string[] => (Array.isArray(v) ? v.map((u: any) => u?.accountId).filter(Boolean) : []);

async function issueFacts(issueId: string): Promise<IssueFacts> {
  const field = await approversFieldId();
  const fields = ['summary', 'project', 'components', 'labels', 'assignee', ...(field ? [field] : [])].join(',');
  const [r, base] = await Promise.all([jiraApi.get(APP, `/rest/api/3/issue/${enc(issueId)}?fields=${fields}`), siteBase()]);
  const f = r.fields || {};
  const project = f.project || {};
  return {
    id: String(r.id),
    key: r.key,
    title: f.summary || '',
    url: `${base}/browse/${r.key}`,
    projectKey: project.key || '',
    projectName: project.name || project.key || '',
    components: (f.components || []).map((c: any) => c.name).filter(Boolean),
    labels: f.labels || [],
    assignee: f.assignee?.accountId || null,
    approversField: field && field in f ? field : undefined,
    approvers: field ? userIds(f[field]) : [],
    serviceDesk: project.projectTypeKey === 'service_desk',
  };
}

async function confluenceComment(id: string, location?: 'footer' | 'inline'): Promise<ConfluenceComment> {
  const order: ('footer' | 'inline')[] = location === 'inline' ? ['inline', 'footer'] : ['footer', 'inline'];
  let last: unknown;
  for (const loc of order) {
    const r = await confluenceApi.raw(APP, `/wiki/api/v2/${loc}-comments/${enc(id)}?body-format=storage`);
    if (!r.ok) {
      last = r.body;
      continue;
    }
    const b = r.body;
    return {
      id: String(b.id),
      pageId: String(b.pageId || b.blogPostId || ''),
      parentCommentId: b.parentCommentId ? String(b.parentCommentId) : undefined,
      location: loc,
      authorId: b.version?.authorId,
      storage: b.body?.storage?.value || '',
      url: b._links?.base && b._links?.webui ? `${b._links.base}${b._links.webui}` : '',
    };
  }
  throw new Error(`comment ${id} not readable: ${JSON.stringify(last).slice(0, 200)}`);
}

const spaces = new Map<string, { key?: string; name?: string }>();
async function confluencePage(id: string, withBodies: boolean): Promise<ConfluencePage> {
  const b = await confluenceApi.get(APP, `/wiki/api/v2/pages/${enc(id)}${withBodies ? '?body-format=storage' : ''}`);
  let space = spaces.get(String(b.spaceId));
  if (!space) {
    const s = await confluenceApi.raw(APP, `/wiki/api/v2/spaces/${enc(String(b.spaceId))}`);
    space = { key: s.body?.key, name: s.body?.name };
    spaces.set(String(b.spaceId), space);
  }
  const version = Number(b.version?.number || 1);
  let previousStorage: string | undefined;
  if (withBodies && version > 1) {
    const prev = await confluenceApi.raw(APP, `/wiki/rest/api/content/${enc(id)}?status=historical&version=${version - 1}&expand=body.storage`);
    if (prev.ok) previousStorage = prev.body?.body?.storage?.value ?? '';
  }
  return {
    id: String(b.id),
    title: b.title || '',
    url: b._links?.base && b._links?.webui ? `${b._links.base}${b._links.webui}` : '',
    spaceKey: space.key,
    spaceName: space.name,
    authorId: b.version?.authorId,
    version,
    storage: b.body?.storage?.value,
    previousStorage,
  };
}

/** Today in the site's time zone is not known to a trigger; UTC is used and absences cover whole days. */
export const todayUtc = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

export async function eventKeyOf(id: string): Promise<string | undefined> {
  return kvs.get<string>(keys.coverEventIndex(id));
}

export function livePorts(): Ports {
  return {
    now: () => Date.now(),
    today: () => todayUtc(),
    appAccounts,
    absencesToday: () => activeAbsences(todayUtc()),
    coverMap: async (absenceId) => ((await kvs.get<CoverMap>(keys.coverMap(absenceId))) as CoverMap | undefined) || null,
    userName,
    claim: (key) => once(key),
    release: (key) => release(key),
    saveEvent: async (ev: CoverEvent) => {
      const existing = await eventKeyOf(ev.id);
      const key = existing || keys.coverEvent(ev.absenceId, Date.parse(ev.receivedAt), ev.id);
      await kvs.set(key, ev);
      if (!existing) await kvs.set(keys.coverEventIndex(ev.id), key);
    },
    getEvent: async (id) => {
      const key = await eventKeyOf(id);
      return key ? ((await kvs.get<CoverEvent>(key)) as CoverEvent | undefined) || null : null;
    },
    jira: {
      issue: issueFacts,
      assignee: async (issueId) => (await jiraApi.get(APP, `/rest/api/3/issue/${enc(issueId)}?fields=assignee`)).fields?.assignee?.accountId || null,
      assign: async (issueId, accountId) => {
        await jiraApi.put(APP, `/rest/api/3/issue/${enc(issueId)}/assignee`, { accountId });
      },
      isWatching: async (issueId, accountId) => {
        const w = await jiraApi.get(APP, `/rest/api/3/issue/${enc(issueId)}/watchers`);
        return (w.watchers || []).some((u: any) => u.accountId === accountId);
      },
      addWatcher: async (issueId, accountId) => {
        await jiraApi.post(APP, `/rest/api/3/issue/${enc(issueId)}/watchers`, JSON.stringify(accountId));
      },
      removeWatcher: (issueId, accountId) => jiraApi.del(APP, `/rest/api/3/issue/${enc(issueId)}/watchers?accountId=${enc(accountId)}`),
      approversField: approversFieldId,
      approvers: async (issueId, fieldId) => userIds((await jiraApi.get(APP, `/rest/api/3/issue/${enc(issueId)}?fields=${fieldId}`)).fields?.[fieldId]),
      setApprovers: async (issueId, fieldId, accountIds) => {
        await jiraApi.put(APP, `/rest/api/3/issue/${enc(issueId)}?notifyUsers=true`, { fields: { [fieldId]: accountIds.map((accountId) => ({ accountId })) } });
      },
      postReply: async (issueId, adf, marker) => {
        const r = await jiraApi.post(APP, `/rest/api/3/issue/${enc(issueId)}/comment`, { body: adf, properties: [{ key: 'locum.reply', value: marker }] });
        return String(r.id);
      },
      deleteComment: (issueId, commentId) => jiraApi.del(APP, `/rest/api/3/issue/${enc(issueId)}/comment/${enc(commentId)}`),
      getHandoff: async (issueId) => {
        const r = await jiraApi.raw(APP, `/rest/api/3/issue/${enc(issueId)}/properties/locum.handoff`);
        return r.ok ? ((r.body?.value as HandoffNote) ?? null) : null;
      },
      setHandoff: async (issueId, note) => {
        if (note) await jiraApi.put(APP, `/rest/api/3/issue/${enc(issueId)}/properties/locum.handoff`, note);
        else await jiraApi.del(APP, `/rest/api/3/issue/${enc(issueId)}/properties/locum.handoff`);
      },
    },
    confluence: {
      comment: confluenceComment,
      page: confluencePage,
      postReply: async (t, storage) => {
        const body = { body: { representation: 'storage', value: storage }, ...(t.parentCommentId ? { parentCommentId: t.parentCommentId } : { pageId: t.pageId }) };
        const r = await confluenceApi.post(APP, `/wiki/api/v2/${t.location}-comments`, body);
        return String(r.id);
      },
      deleteComment: (id, location) => confluenceApi.del(APP, `/wiki/api/v2/${location}-comments/${enc(id)}`),
    },
  };
}
