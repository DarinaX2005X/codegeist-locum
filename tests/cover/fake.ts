// In-memory site for the live-cover pipeline: issues, watchers, approvers, comments, Confluence pages.
import type { Absence, CoverEvent, CoverMap, HandoffNote } from '../../src/shared/types';
import type { Ports } from '../../src/backend/cover/ports';
import { DEFAULT_POLICY } from '../../src/backend/cover/absences';

export const APP = 'app-locum';
export const ALANA = 'alana';
export const MITCH = 'mitch';
export const ADA = 'ada';
export const DARINA = 'darina';
export const NAMES: Record<string, string> = { [ALANA]: 'Alana Grant', [MITCH]: 'Mitch Davis', [ADA]: 'Ada Isadora', [DARINA]: 'Darina' };
export const TODAY = '2026-12-14';

export interface FakeIssue {
  id: string;
  key: string;
  summary: string;
  projectKey: string;
  projectName: string;
  components: string[];
  labels: string[];
  assignee: string | null;
  watchers: string[];
  approvers?: string[];
  serviceDesk?: boolean;
  comments: { id: string; body: unknown; props?: unknown }[];
  handoff?: HandoffNote | null;
}

export function absence(over: Partial<Absence> = {}): Absence {
  return {
    id: 'abs_1',
    accountId: ALANA,
    from: '2026-12-10',
    to: '2027-01-05',
    kind: 'leave',
    status: 'active',
    policy: DEFAULT_POLICY,
    source: 'locum',
    planIds: [],
    createdBy: DARINA,
    createdAt: '2026-12-09T10:00:00Z',
    ...over,
  };
}

export function coverMap(over: Partial<CoverMap> = {}): CoverMap {
  const hold = [{ kind: 'exclusivity' as const, value: 4, phrase: 'only Alana worked on it', items: [], source: 'jira' as const }];
  const row = (topic: any, topicName: string, cover: string | null) => ({ topic, topicName, cover, from: '2026-12-10', to: '2027-01-05', evidence: cover ? [] : hold, text: '', runnersUp: [], changedByUser: false });
  const assignments = [
    row('component:FAC:Refunds', 'Refunds', MITCH),
    row('project:FAC', 'Facilities', MITCH),
    row('label:nordea', 'Nordea reconciliation', null),
    row('approvals:HR', 'HR approvals', ADA),
    row('space:OPS', 'Ops pages', ADA),
  ];
  return {
    absenceId: 'abs_1',
    version: 1,
    topics: assignments.map((a) => ({ ref: a.topic, name: a.topicName, share: 0.2, items: [] })),
    assignments,
    fallback: MITCH,
    computedAt: '2026-12-09T10:00:00Z',
    health: { teamworkGraph: 'ok', confluence: 'ok', historyItems: 10, candidates: 4, notes: [] },
    ...over,
  };
}

export function makeSite() {
  let clock = Date.parse('2026-12-14T10:00:05Z');
  let seq = 100;
  const site = {
    absences: [absence()] as Absence[],
    maps: { abs_1: coverMap() } as Record<string, CoverMap | null>,
    issues: {} as Record<string, FakeIssue>,
    pages: {} as Record<string, { id: string; title: string; spaceKey: string; authorId: string; version: number; storage: string; previous?: string }>,
    ccomments: {} as Record<string, { id: string; pageId: string; parentCommentId?: string; location: 'footer' | 'inline'; authorId: string; storage: string }>,
    claims: new Set<string>(),
    events: new Map<string, CoverEvent>(),
    calls: [] as string[],
    failAssign: false,
    tick(ms: number) {
      clock += ms;
    },
  };
  const issue = (id: string) => {
    const i = site.issues[id] || Object.values(site.issues).find((x) => x.key === id);
    if (!i) throw new Error(`no issue ${id}`);
    return i;
  };
  const ports: Ports = {
    now: () => clock,
    today: () => TODAY,
    appAccounts: async () => [APP],
    absencesToday: async () => site.absences.filter((a) => a.status !== 'cancelled' && a.from <= TODAY && TODAY <= a.to),
    coverMap: async (id) => site.maps[id] ?? null,
    userName: async (id) => NAMES[id] || 'A colleague',
    claim: async (k) => (site.claims.has(k) ? false : (site.claims.add(k), true)),
    release: async (k) => {
      site.claims.delete(k);
    },
    saveEvent: async (ev) => {
      site.events.set(ev.id, JSON.parse(JSON.stringify(ev)));
    },
    getEvent: async (id) => (site.events.has(id) ? JSON.parse(JSON.stringify(site.events.get(id))) : null),
    jira: {
      issue: async (id) => {
        const i = issue(id);
        return {
          id: i.id,
          key: i.key,
          title: i.summary,
          url: `https://site/browse/${i.key}`,
          projectKey: i.projectKey,
          projectName: i.projectName,
          components: i.components,
          labels: i.labels,
          assignee: i.assignee,
          approversField: i.approvers ? 'customfield_10003' : undefined,
          approvers: i.approvers || [],
          serviceDesk: !!i.serviceDesk,
        };
      },
      assignee: async (id) => issue(id).assignee,
      assign: async (id, who) => {
        site.calls.push(`assign ${id} ${who}`);
        if (site.failAssign) throw new Error('Locum does not have permission for this on your site.');
        issue(id).assignee = who;
      },
      isWatching: async (id, who) => issue(id).watchers.includes(who),
      addWatcher: async (id, who) => {
        site.calls.push(`watch ${id} ${who}`);
        issue(id).watchers.push(who);
      },
      removeWatcher: async (id, who) => {
        site.calls.push(`unwatch ${id} ${who}`);
        issue(id).watchers = issue(id).watchers.filter((x) => x !== who);
      },
      approversField: async () => 'customfield_10003',
      approvers: async (id) => [...(issue(id).approvers || [])],
      setApprovers: async (id, _f, ids) => {
        site.calls.push(`approvers ${id} ${ids.join(',')}`);
        issue(id).approvers = [...ids];
      },
      postReply: async (id, adf, marker) => {
        const cid = String(++seq);
        site.calls.push(`reply ${id}`);
        issue(id).comments.push({ id: cid, body: adf, props: marker });
        return cid;
      },
      deleteComment: async (id, cid) => {
        site.calls.push(`delete-comment ${id} ${cid}`);
        issue(id).comments = issue(id).comments.filter((c) => c.id !== cid);
      },
      getHandoff: async (id) => issue(id).handoff ?? null,
      setHandoff: async (id, note) => {
        issue(id).handoff = note;
      },
    },
    confluence: {
      comment: async (id) => {
        const c = site.ccomments[id];
        return { ...c, url: `https://site/wiki/c/${id}` };
      },
      page: async (id) => {
        const p = site.pages[id];
        return { id: p.id, title: p.title, url: `https://site/wiki/p/${id}`, spaceKey: p.spaceKey, spaceName: p.spaceKey, authorId: p.authorId, version: p.version, storage: p.storage, previousStorage: p.previous };
      },
      postReply: async (t, storage) => {
        const id = String(++seq);
        site.calls.push(`creply ${t.parentCommentId || t.pageId}`);
        site.ccomments[id] = { id, pageId: t.pageId, parentCommentId: t.parentCommentId, location: t.location, authorId: APP, storage };
        return id;
      },
      deleteComment: async (id) => {
        site.calls.push(`cdelete ${id}`);
        delete site.ccomments[id];
      },
    },
  };
  return { site, ports };
}

export function addIssue(site: ReturnType<typeof makeSite>['site'], over: Partial<FakeIssue> = {}): FakeIssue {
  const i: FakeIssue = {
    id: '10042',
    key: 'FAC-7',
    summary: 'Broken badge reader',
    projectKey: 'FAC',
    projectName: 'Facilities',
    components: [],
    labels: [],
    assignee: null,
    watchers: [],
    comments: [],
    ...over,
  };
  site.issues[i.id] = i;
  return i;
}

export const mentionEvent = (issue: FakeIssue, who: string[], over: Record<string, unknown> = {}) => ({
  eventType: 'avi:jira:mentioned:comment',
  timestamp: String(Date.parse('2026-12-14T10:00:04.700Z')),
  atlassianId: DARINA,
  selfGenerated: false,
  issue: { id: issue.id, key: issue.key },
  comment: { id: '5001', author: { accountId: DARINA }, body: 'Can you check this?' },
  mentionedAccountIds: who,
  ...over,
});
