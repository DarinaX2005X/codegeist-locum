import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  jira: new Map<string, any>(),
  conf: new Map<string, any>(),
  twg: (op: string, vars: any): any => ({ state: 'empty', edges: [], hasNextPage: false }),
  absences: [] as any[],
  delayMs: 0,
}));

vi.mock('../../src/backend/platform', async () => {
  const lim = async <A, B>(items: A[], limit: number, fn: (a: A, i: number) => Promise<B>) => Promise.all(items.map(fn));
  const find = (m: Map<string, any>, path: string) => {
    for (const [k, v] of m) if (path.startsWith(k) || path.includes(k)) return typeof v === 'function' ? v(path) : v;
    return undefined;
  };
  const lag = () => (state.delayMs ? new Promise((r) => setTimeout(r, state.delayMs)) : Promise.resolve());
  return {
    mapLimit: lim,
    defineJob: () => undefined,
    listByPrefix: async () => state.absences.map((value, i) => ({ key: `absence:${i}`, value })),
    kvs: { get: async () => undefined, set: async () => undefined },
    ari: { user: (id: string) => `ari:cloud:identity::user/${id}` },
    enc: encodeURIComponent,
    jiraApi: {
      get: async (_a: any, path: string) => { await lag(); const v = find(state.jira, path); if (v === undefined) throw new Error(`no fixture for ${path}`); return v; },
      raw: async (_a: any, path: string) => { const v = find(state.jira, path); return { status: v === undefined ? 404 : 200, ok: v !== undefined, ms: 1, body: v }; },
    },
    confluenceApi: {
      get: async (_a: any, path: string) => { const v = find(state.conf, path); if (v === undefined) throw new Error(`no fixture for ${path}`); return v; },
      raw: async (_a: any, path: string) => { const v = find(state.conf, path); return { status: v === undefined ? 404 : 200, ok: v !== undefined, ms: 1, body: v }; },
    },
    twg: async (_a: any, op: string, _q: string, vars: any) => state.twg(op, vars),
    log: { warn: () => undefined, info: () => undefined, error: () => undefined },
  };
});

import { buildSignals } from '../../src/backend/signals';

const user = (id: string, name: string, extra: any = {}) => ({ accountId: id, displayName: name, active: true, accountType: 'atlassian', avatarUrls: {}, ...extra });
const iss = (id: number, assignee: string, over: any = {}) => ({
  id: String(id), key: `PAY-${id}`,
  fields: {
    summary: `Item ${id}`, status: { name: 'To Do', statusCategory: { key: 'new' } }, duedate: null, project: { key: 'PAY' },
    components: [{ name: 'Payments' }], labels: [], issuetype: { name: 'Bug' }, issuelinks: [], subtasks: [],
    updated: '2025-06-01T10:00:00.000+0000', created: '2025-05-01T10:00:00.000+0000', assignee: { accountId: assignee }, reporter: { accountId: 'mitch' }, ...over,
  },
});

function site() {
  state.jira = new Map<string, any>([
    ['/rest/api/3/serverInfo', { baseUrl: 'https://x.atlassian.net' }],
    ['/rest/api/3/myself', { timeZone: 'Asia/Almaty' }],
    ['/rest/api/3/user/bulk', { values: [user('alana', 'Alana Grant'), user('mitch', 'Mitch Davis'), user('ada', 'Ada Isadora'), user('bot', 'Bot', { accountType: 'app' })] }],
    ['/rest/api/3/user/assignable/search', [user('alana', 'Alana Grant'), user('mitch', 'Mitch Davis'), user('ada', 'Ada Isadora'), user('bot', 'Bot', { accountType: 'app' })]],
    ['/rest/api/3/search/jql', (path: string) => {
      const jql = decodeURIComponent(path.split('jql=')[1].split('&')[0]);
      if (jql.startsWith('assignee = "alana" AND statusCategory')) return { issues: [iss(1, 'alana', { duedate: '2026-12-20' }), iss(2, 'alana')] };
      if (jql.startsWith('assignee = "alana"')) return { issues: [iss(1, 'alana'), iss(3, 'alana', { status: { name: 'Done', statusCategory: { key: 'done' } }, resolutiondate: '2025-06-02T10:00:00.000+0000' })] };
      if (jql.startsWith('reporter')) return { issues: [] };
      if (jql.startsWith('project')) return { issues: [iss(1, 'alana'), iss(4, 'mitch'), iss(5, 'mitch'), iss(6, 'ada')] };
      if (jql.startsWith('assignee = "mitch" AND statusCategory')) return { issues: [iss(4, 'mitch', { duedate: '2026-12-21' })] };
      if (jql.startsWith('assignee = "mitch"')) return { issues: [iss(4, 'mitch'), iss(2, 'mitch')] };
      return { issues: [] };
    }],
    ['/rest/servicedeskapi/servicedesk?', { values: [{ id: '4', projectKey: 'HR' }] }],
    ['/rest/servicedeskapi/servicedesk/4/requesttype', { values: [{ id: '95', name: 'Request for Leave' }, { id: '96', name: 'Leave policy question' }] }],
    ['/rest/servicedeskapi/request/20001/approval', { values: [{ finalDecision: 'approved' }] }],
    ['/rest/servicedeskapi/request?', {
      values: [
        { issueId: '20001', issueKey: 'HR-9', reporter: { accountId: 'ada' }, currentStatus: { status: 'Approved' }, requestFieldValues: [{ label: 'Start date', value: '2026-12-22' }, { label: 'End date', value: '2027-01-04' }] },
        { issueId: '20002', issueKey: 'HR-10', reporter: { accountId: 'mitch' }, currentStatus: { status: 'Open' }, requestFieldValues: [{ label: 'Summary', value: 'no dates' }] },
      ],
    }],
  ]);
  state.conf = new Map<string, any>([
    ['/wiki/api/v2/spaces', { results: [] }],
    ['/wiki/rest/api/content/search', (path: string) => ({ results: path.includes('alana') || path.includes('mitch') ? [{ id: '900', space: { key: 'PAY' }, version: { when: '2025-05-01T00:00:00.000Z' } }] : [] })],
    ['/wiki/api/v2/pages/900/versions', { results: [{ authorId: 'alana' }, { authorId: 'mitch' }] }],
  ]);
  state.absences = [{ id: 'abs_1', accountId: 'mitch', from: '2026-12-15', to: '2026-12-16', status: 'planned', source: 'locum', kind: 'leave' }];
  state.delayMs = 0;
}

const run = (over: any = {}) => buildSignals({ subject: 'alana', period: { from: '2026-12-16', to: '2026-12-30' }, cloudId: 'c1', today: '2026-12-14', ...over });

beforeEach(site);

describe('buildSignals on a fake site', () => {
  it('builds people, open work, activity, absences and assignable, and drops bots', async () => {
    state.twg = () => ({ state: 'empty', edges: [], hasNextPage: false });
    const b = await run();
    expect(b.subject).toBe('alana');
    expect(b.people.map((p) => p.displayName)).toEqual(['Alana Grant', 'Mitch Davis', 'Ada Isadora']);
    expect(b.openWork.map((w) => w.key).sort()).toEqual(['PAY-1', 'PAY-2', 'PAY-4']);
    expect(b.openWork[0].due).toBe('2026-12-20');
    expect(b.assignable.PAY).toEqual(['ada', 'alana', 'mitch']);
    expect(b.site).toEqual({ cloudId: 'c1', timeZone: 'Asia/Almaty', baseUrl: 'https://x.atlassian.net' });
    expect(b.activity.some((a) => a.actor === 'alana' && a.role === 'resolver')).toBe(true);
    expect(b.activity.every((a) => ['alana', 'mitch', 'ada'].includes(a.actor))).toBe(true);
    // Locum absence plus the approved leave request; the one without dates is counted, not guessed.
    expect(b.absences.map((a) => [a.accountId, a.source])).toEqual([['mitch', 'locum'], ['ada', 'jsm-request']]);
    expect(b.absences[1]).toMatchObject({ id: 'abs_jsm_20001', from: '2026-12-22', to: '2027-01-04', status: 'planned' });
    expect(b.health.notes.join(' ')).toMatch(/1 leave request had no readable dates/);
  });

  it('falls back to Confluence page history for co-work and says Teamwork Graph is empty', async () => {
    const b = await run();
    expect(b.health.teamworkGraph).toBe('empty');
    expect(b.health.confluence).toBe('ok');
    expect(b.health.notes.join(' ')).toMatch(/Teamwork Graph has no teams or content for Alana Grant/);
    expect(b.coWork.find((c) => c.b === 'mitch' && c.source === 'confluence')?.items).toEqual(['confluence:page:900']);
    expect(b.coWork.find((c) => c.b === 'mitch' && c.source === 'jira')?.items).toEqual(['jira:issue:1', 'jira:issue:2', 'jira:issue:3']); // Mitch reported two and was assigned one
  });

  it('uses shared Atlassian Teams from Teamwork Graph as co-work', async () => {
    state.twg = (op) => op === 'teams'
      ? { state: 'ok', edges: [{ node: { id: 'ari:cloud:identity::team/t1' } }], hasNextPage: false }
      : op === 'members'
        ? { state: 'ok', edges: [{ node: { accountId: 'alana' } }, { node: { accountId: 'ada' } }], hasNextPage: false }
        : { state: 'empty', edges: [], hasNextPage: false };
    const b = await run();
    expect(b.health.teamworkGraph).toBe('ok');
    expect(b.coWork.find((c) => c.b === 'ada')).toMatchObject({ items: ['manual:team:t1'], source: 'teamwork-graph' });
    expect(b.people[1].accountId).toBe('ada'); // shared team ranks first
  });

  it('reports a missing Teamwork Graph grant in product words', async () => {
    state.twg = () => ({ state: 'error', error: 'Forbidden: missing scope read:graph:user:atlassian', edges: [], hasNextPage: false });
    const b = await run();
    expect(b.health.teamworkGraph).toBe('no-scope');
    expect(b.health.notes[0]).toBe('Teamwork Graph not granted on this site: reasons use Jira history only. A site admin can grant it when updating Locum.');
  });

  it('survives Confluence being absent and a person with no work', async () => {
    state.conf = new Map();
    state.jira.set('/rest/api/3/search/jql', { issues: [] });
    const b = await run();
    expect(b.health.confluence).toBe('not-connected');
    expect(b.openWork).toEqual([]);
    expect(b.health.notes.join(' ')).toMatch(/no Jira work to learn topics from/);
    expect(b.people.map((p) => p.accountId)).toEqual(['alana']);
  });

  it('stays inside its time budget and says what was left out', async () => {
    state.delayMs = 400;
    const started = Date.now();
    const b = await run({ budgetMs: 600 });
    expect(Date.now() - started).toBeLessThan(1500);
    expect(b.health.notes.join(' ')).toMatch(/did not answer in time|time budget/);
  });

  it('is deterministic for the same input', async () => {
    const strip = (x: any) => ({ ...x, builtAt: '' });
    expect(strip(await run())).toEqual(strip(await run()));
  });

  it('does not read candidates outside the subject’s projects', async () => {
    const seen: string[] = [];
    const orig = state.jira.get('/rest/api/3/search/jql');
    state.jira.set('/rest/api/3/search/jql', (p: string) => { seen.push(decodeURIComponent(p)); return orig(p); });
    await run();
    const candidateReads = seen.filter((s) => /assignee = "(mitch|ada)"/.test(s));
    expect(candidateReads.length).toBeGreaterThan(0);
    expect(candidateReads.every((s) => s.includes('project in ("PAY")'))).toBe(true);
  });
});
