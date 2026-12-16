// Development check steps for live cover, run through the locum-check web trigger:
//   step=cover-seed&absent=<name|id>&cover=<name|id>&project=<KEY>[&space=<KEY>][&desk=<KEY>][&mode=reply-only]
//   step=cover-fire&kind=mention|assign|describe|confluence|approval&absence=<id>   (acts as `as`, like a person would)
//   step=cover-events[&absence=<id>]    step=cover-undo&id=<eventId>    step=cover-clean    step=cover-probe
// Test absences are marked `cover:test:<id>` and removed by cover-clean with their cover maps, events and items.
import type { Absence, CoverEvent, CoverMap } from '../../shared/types';
import { confluenceApi, defineJob, enc, jiraApi, keys, kvs, listByPrefix, newId } from '../platform';
import { DEFAULT_POLICY } from './policy';
import { handleJiraEvent, undoEvent } from './handle';
import { discoverLeave } from './leave';
import { appAccounts, approversFieldId, livePorts, todayUtc } from './live';

type Body = { query: Record<string, string[]>; out: { value?: Record<string, unknown> } };
const q = (b: Body, k: string) => b.query?.[k]?.[0];
const asOf = (b: Body) => q(b, 'as') || 'app';

function step(name: string, fn: (b: Body) => Promise<Record<string, unknown>>) {
  defineJob(`check:${name}`, async (body) => {
    const b = body as unknown as Body;
    b.out.value = await fn(b);
  });
}

async function person(who: string): Promise<{ accountId: string; displayName: string }> {
  if (/^[0-9a-f]{24}$|^\d+:[0-9a-f-]{36}$|^[0-9a-f]{6}:/i.test(who)) {
    const u = await jiraApi.get('app', `/rest/api/3/user?accountId=${enc(who)}`);
    return { accountId: u.accountId, displayName: u.displayName };
  }
  const found: any[] = await jiraApi.get('app', `/rest/api/3/user/search?query=${enc(who)}&maxResults=5`);
  const hit = found.find((u) => u.accountType === 'atlassian' && u.active);
  if (!hit) throw new Error(`nobody called ${who} on this site`);
  return { accountId: hit.accountId, displayName: hit.displayName };
}

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

const adfMention = (text: string, id: string) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }, { type: 'mention', attrs: { id } }, { type: 'text', text: ' ' }] }] });

async function track(kind: string, id: string) {
  await kvs.set(`cover:test:item:${kind}:${id}`, { kind, id, at: Date.now() });
}

export function registerCoverChecks() {
  step('cover-probe', async () => ({
    appAccounts: await appAccounts(),
    approversField: await approversFieldId(),
    leave: await discoverLeave(),
  }));

  step('cover-seed', async (b) => {
    const absent = await person(q(b, 'absent') || 'Alana Grant');
    const cover = await person(q(b, 'cover') || 'Mitch Davis');
    const project = q(b, 'project') || 'LPRB';
    const today = todayUtc();
    const to = addDays(today, Number(q(b, 'days') || 7));
    const id = newId('abs');
    const absence: Absence = {
      id,
      accountId: absent.accountId,
      from: today,
      to,
      kind: 'leave',
      note: 'live cover check',
      coverMapVersion: 1,
      status: 'active',
      policy: q(b, 'mode') === 'reply-only' ? { ...DEFAULT_POLICY, mode: 'reply-only' } : DEFAULT_POLICY,
      source: 'locum',
      planIds: [],
      createdBy: asOf(b),
      createdAt: new Date().toISOString(),
    };
    const row = (topic: any, topicName: string) => ({ topic, topicName, cover: cover.accountId, from: today, to, evidence: [], text: '', runnersUp: [], changedByUser: false });
    const assignments = [row(`project:${project}`, q(b, 'topicName') || 'Locum probe work')];
    if (q(b, 'space')) assignments.push(row(`space:${q(b, 'space')}`, 'Locum probe pages'));
    if (q(b, 'desk')) assignments.push(row(`approvals:${q(b, 'desk')}`, 'device approvals'));
    if (q(b, 'hold')) {
      assignments.push({
        ...row(`label:${q(b, 'hold')}`, q(b, 'hold')!),
        cover: null as any,
        evidence: [{ kind: 'exclusivity', value: 3, phrase: `only ${absent.displayName} worked on it`, items: [], source: 'jira' }] as any,
      });
    }
    const map: CoverMap = {
      absenceId: id,
      version: 1,
      topics: assignments.map((a) => ({ ref: a.topic, name: a.topicName, share: 1 / assignments.length, items: [] })),
      assignments,
      fallback: cover.accountId,
      computedAt: new Date().toISOString(),
      health: { teamworkGraph: 'unavailable', confluence: 'ok', historyItems: 0, candidates: 0, notes: ['live cover check'] },
    };
    await kvs.set(keys.absence(id), absence);
    await kvs.set(keys.coverMap(id), map);
    await kvs.set(`cover:test:${id}`, { id, at: Date.now() });
    return { absenceId: id, absent, cover, from: today, to, topics: assignments.map((a) => a.topic) };
  });

  step('cover-fire', async (b) => {
    const as = asOf(b);
    const absence = (await kvs.get<Absence>(keys.absence(q(b, 'absence') || ''))) as Absence | undefined;
    if (!absence) throw new Error('absence not found: pass absence=<id> from cover-seed');
    const kind = q(b, 'kind') || 'mention';
    const firedAt = Date.now();
    const project = q(b, 'project') || 'LPRB';
    const issueKey = q(b, 'issue');
    const newIssue = async (fields: Record<string, unknown>) => {
      const meta = await jiraApi.get(as, `/rest/api/3/project/${enc(project)}`);
      const type = (meta.issueTypes || []).find((t: any) => !t.subtask && /task/i.test(t.name)) || (meta.issueTypes || []).find((t: any) => !t.subtask);
      const r = await jiraApi.post(as, '/rest/api/3/issue', { fields: { project: { key: project }, issuetype: { id: type.id }, summary: `Live cover check ${new Date().toISOString().slice(11, 19)}`, ...fields } });
      await track('issue', r.key);
      return r.key as string;
    };
    if (kind === 'mention') {
      const key = issueKey || (await newIssue(q(b, 'labels') ? { labels: [q(b, 'labels')] } : {}));
      const c = await jiraApi.post(as, `/rest/api/3/issue/${key}/comment`, { body: adfMention('Could you check the numbers here before Friday? ', absence.accountId) });
      return { kind, issue: key, comment: c.id, firedAt };
    }
    if (kind === 'describe') {
      const key = await newIssue({ description: adfMention('Needs a review from ', absence.accountId) });
      return { kind, issue: key, firedAt };
    }
    if (kind === 'assign') {
      const key = issueKey || (await newIssue({}));
      await jiraApi.put(as, `/rest/api/3/issue/${key}/assignee`, { accountId: absence.accountId });
      return { kind, issue: key, firedAt };
    }
    if (kind === 'confluence') {
      const spaceKey = q(b, 'space') || 'LOCUMPRB';
      const spaces = await confluenceApi.get(as, `/wiki/api/v2/spaces?keys=${enc(spaceKey)}`);
      const spaceId = spaces.results?.[0]?.id;
      if (!spaceId) throw new Error(`space ${spaceKey} not found`);
      let pageId = q(b, 'page');
      if (!pageId) {
        const pg = await confluenceApi.post(as, '/wiki/api/v2/pages', { spaceId, status: 'current', title: `Live cover check ${Date.now()}`, body: { representation: 'storage', value: '<p>Locum live cover check page.</p>' } });
        pageId = String(pg.id);
        await track('page', pageId);
      }
      const fc = await confluenceApi.post(as, '/wiki/api/v2/footer-comments', { pageId, body: { representation: 'storage', value: `<p>Can you confirm this before Friday? <ac:link><ri:user ri:account-id="${absence.accountId}" /></ac:link></p>` } });
      return { kind, page: pageId, comment: fc.id, firedAt };
    }
    if (kind === 'approval') {
      const desk = q(b, 'desk') || 'LPSD';
      const desks = await jiraApi.get(as, '/rest/servicedeskapi/servicedesk?limit=100');
      const d = (desks.values || []).find((x: any) => x.projectKey === desk);
      if (!d) throw new Error(`service desk ${desk} not found`);
      const fid = await approversFieldId();
      const types = await jiraApi.get(as, `/rest/servicedeskapi/servicedesk/${d.id}/requesttype?limit=100`);
      let pick: any;
      for (const t of types.values || []) {
        const f = await jiraApi.get(as, `/rest/servicedeskapi/servicedesk/${d.id}/requesttype/${t.id}/field`);
        if ((f.requestTypeFields || []).some((x: any) => x.fieldId === fid)) {
          pick = t;
          break;
        }
      }
      if (!pick) throw new Error('no request type with an Approvers field');
      const r = await jiraApi.post(as, '/rest/servicedeskapi/request', { serviceDeskId: d.id, requestTypeId: pick.id, requestFieldValues: { summary: `Live cover check approval ${new Date().toISOString().slice(11, 19)}`, description: 'Waiting on an approver who is out.', [fid!]: [{ accountId: absence.accountId }] } });
      await track('issue', r.issueKey);
      return { kind, issue: r.issueKey, requestType: pick.name, firedAt };
    }
    throw new Error(`unknown kind ${kind}`);
  });

  step('cover-events', async (b) => {
    const prefix = q(b, 'absence') ? keys.coverEventsOf(q(b, 'absence')!) : 'cev:';
    const rows = await listByPrefix<CoverEvent>(prefix, 200);
    const events = rows.map((r) => r.value).sort((x, y) => y.receivedAt.localeCompare(x.receivedAt));
    return { count: events.length, events: events.slice(0, Number(q(b, 'limit') || 20)) };
  });

  /** The issue as Jira has it now (GET read-back): assignee, watchers, approvers, pending approvals, Locum's replies. */
  step('cover-verify', async (b) => {
    const key = q(b, 'issue') || '';
    const field = await approversFieldId();
    const apps = await appAccounts();
    const i = await jiraApi.get('app', `/rest/api/3/issue/${enc(key)}?fields=assignee,comment${field ? `,${field}` : ''}`);
    const w = await jiraApi.get('app', `/rest/api/3/issue/${enc(key)}/watchers`);
    const ap = await jiraApi.raw('app', `/rest/servicedeskapi/request/${enc(key)}/approval`);
    return {
      issue: key,
      assignee: i.fields?.assignee?.displayName || null,
      watchers: (w.watchers || []).map((u: any) => u.displayName),
      approvers: field ? (i.fields?.[field] || []).map((u: any) => u.displayName) : [],
      pendingApprovals: ap.ok ? (ap.body?.values || []).map((a: any) => ({ decision: a.finalDecision, approvers: (a.approvers || []).map((x: any) => x.approver?.displayName) })) : null,
      locumReplies: (i.fields?.comment?.comments || []).filter((c: any) => apps.includes(c.author?.accountId)).map((c: any) => c.id),
    };
  });

  step('cover-undo', async (b) => ({ event: await undoEvent(livePorts(), q(b, 'id') || '', asOf(b)) }));

  /** Delivers the same Jira event again (Forge may redeliver): rebuilt from a stored CoverEvent id. Must do nothing. */
  step('cover-replay', async (b) => {
    const id = q(b, 'id') || '';
    const [key, absent] = id.split('|');
    const parts = key.split(':');
    const timestamp = parts.pop()!;
    const commentId = parts.pop()!;
    const issueId = parts.pop()!;
    const eventType = parts.join(':');
    const event: any = { eventType, timestamp, atlassianId: asOf(b), selfGenerated: false, issue: { id: issueId }, mentionedAccountIds: [absent] };
    if (commentId) event.comment = { id: commentId };
    if (eventType === 'avi:jira:assigned:issue') event.changelog = { items: [{ field: 'assignee', to: absent }] };
    const before = (await listByPrefix<CoverEvent>('cev:', 500)).length;
    const out = await handleJiraEvent(livePorts(), event);
    const after = (await listByPrefix<CoverEvent>('cev:', 500)).length;
    return { outcome: out.status, newEvents: after - before };
  });

  step('cover-clean', async (b) => {
    const as = asOf(b);
    const removed: string[] = [];
    for (const t of await listByPrefix<{ id: string }>('cover:test:abs', 100)) {
      const id = t.value.id;
      for (const e of await listByPrefix<CoverEvent>(keys.coverEventsOf(id), 500)) {
        await kvs.delete(keys.coverEventIndex(e.value.id));
        await kvs.delete(e.key);
      }
      await kvs.delete(keys.coverMap(id));
      await kvs.delete(keys.absence(id));
      await kvs.delete(t.key);
      removed.push(id);
    }
    const items: string[] = [];
    if (q(b, 'items') !== 'keep') {
      for (const t of await listByPrefix<{ kind: string; id: string }>('cover:test:item:', 200)) {
        const r = t.value.kind === 'issue' ? await jiraApi.raw(as, `/rest/api/3/issue/${enc(t.value.id)}`, { method: 'DELETE' }) : await confluenceApi.raw(as, `/wiki/api/v2/pages/${enc(t.value.id)}`, { method: 'DELETE' });
        items.push(`${t.value.kind} ${t.value.id}: ${r.status}`);
        if (r.ok || r.status === 404) await kvs.delete(t.key);
      }
    }
    return { removed, items };
  });
}
