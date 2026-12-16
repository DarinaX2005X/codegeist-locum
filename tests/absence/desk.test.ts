import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ResolverPayload, SignalBundle } from '../../src/shared/types';
import type { CallContext } from '../../src/backend/platform';

const mock = vi.hoisted(() => {
  const records = new Map<string, unknown>();
  const users = ['owner', 'finance', 'backup'].map(accountId => ({ accountId, displayName: accountId.toUpperCase(), active: true, accountType: 'atlassian' }));
  return { records, users, current: 'owner', hidden: false, comments: [] as unknown[], signals: vi.fn() };
});
vi.mock('@forge/kvs', () => {
  const { records } = mock;
  const kvs = {
    get: async (k: string) => structuredClone(records.get(k)),
    set: async (k: string, v: unknown, opts?: { keyPolicy: string }) => {
      if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && records.has(k)) throw new Error('Already exists');
      records.set(k, structuredClone(v));
    },
    delete: async (k: string) => records.delete(k),
    transact: () => {
      const edits = new Map<string, unknown>();
      return {
        set(k: string, v: unknown) { edits.set(k, v); return this; },
        delete(k: string) { edits.set(k, undefined); return this; },
        async execute() { edits.forEach((v, k) => v === undefined ? records.delete(k) : records.set(k, structuredClone(v))); },
      };
    },
    query: () => ({
      prefix: '',
      where(_: string, p: string) { this.prefix = p; return this; },
      limit() { return this; },
      async getMany() { return { results: [...records].filter(([key]) => key.startsWith(this.prefix)).map(([key,value]) => ({ key, value })) }; },
    }),
  };
  return { kvs, WhereConditions: { beginsWith: (v: string) => v } };
});

vi.mock('../../src/backend/platform/api', () => ({
  enc: encodeURIComponent,
  mapLimit: async (rows: unknown[], _: number, fn: (v: unknown) => unknown) => Promise.all(rows.map(fn)),
  jiraApi: {
    get: async (_: unknown, path: string) => {
      if (path.endsWith('/myself')) return mock.users.find(u => u.accountId === mock.current);
      if (path.includes('/user/bulk')) return { values: mock.users };
      if (path.endsWith('/field')) return [];
      if (path.endsWith('/serverInfo')) return { baseUrl: 'https://example.atlassian.net' };
      if (path.includes('/issue/42?')) return { id: '42', key: 'FIN-1', fields: { summary: 'Review invoice', project: { key: 'FIN' } } };
      throw new Error(path);
    },
    raw: async (_: unknown, path: string) => {
      if (path.includes('/users/search')) return { ok: true, body: [...mock.users, {accountType:'app',accountId:'bot'}] };
      if (path.includes('/myself')) return { ok: true, body: { accountId: 'app-me' } };
      if (path.includes('/user?')) return { ok: true, body: mock.users.find(u => path.endsWith(u.accountId)) };
      if (path.includes('/issue/42/')) return { ok: !mock.hidden, body: { id: '44' } };
      throw new Error(path);
    },
    post: async (_: unknown, path: string, body: unknown) => {
      if (!path.endsWith('/comment')) throw new Error(path);
      mock.comments.push(body); return { id: '77' };
    },
    del: async (_: unknown, path: string) => {
      if (path.endsWith('/comment/77')) mock.comments.pop();
      else throw new Error(path);
    },
  },
  confluenceApi: { raw: async () => ({ ok: false }) },
}));
vi.mock('../../src/backend/signals', () => ({ buildSignals: mock.signals }));

import '../../src/backend/absence';
import '../../src/backend/cover';
import { getResolver, getJob } from '../../src/backend/platform';
import { livePorts } from '../../src/backend/cover/live';
import { handleJiraEvent } from '../../src/backend/cover/handle';
import { today, encodeMap, readMap } from '../../src/backend/absence/store';
import { addDays, buildCoverMap } from '../../src/shared/engine';

const day = today();
const owner = { accountId: 'owner', cloudId: 'site1' };
const other = { ...owner, accountId: 'finance' };
const input: ResolverPayload<'absence.save'> = {
  accountId: owner.accountId, kind: 'other', from: day, to: addDays(day, 6), source: 'locum',
  policy: { mode: 'reply-only', pass: { assignment: 'assign', mention: 'none', approval: 'none' }, replyOncePerThread: true },
};
const save = (p = input, ctx: CallContext = owner) => getResolver('absence.save')!(p, ctx);
const compute = (absenceId: string, ctx = owner) => getResolver('cover.compute')!({ absenceId }, ctx);
const board = (ctx = owner) => getResolver('board.get')!({ from: day, weeks: 4 }, ctx);
const cancel = (absenceId: string, ctx = owner) => getResolver('absence.cancel')!({ absenceId }, ctx);
const events = (absenceId?: string, ctx = owner) => getResolver('cover.events')!({ absenceId }, ctx);
const decide = (absenceId: string, version: number, changes: ResolverPayload<'cover.decide'>['changes'] = [], ctx = owner) =>
  getResolver('cover.decide')!({ absenceId, version, changes }, ctx);
const mention = () => handleJiraEvent(livePorts(), { eventType:'avi:jira:mentioned:comment', atlassianId:'reporter', mentionedAccountIds:['owner'], comment: { id:'44' }, issue: { id:'42' }, timestamp: '1797200000000' });
function bundle(): SignalBundle {
  return {
    people: mock.users, subject: 'owner', builtAt: day+'T00:00:00Z', coWork: [], period: { from: day, to: input.to },
    site: { cloudId: 'site1', baseUrl: 'https://example.atlassian.net', timeZone: 'UTC' },
    assignable: { FIN: mock.users.map(p => p.accountId) }, openWork: [], absences: [],
    activity: ['owner','finance','finance'].map((actor,i) => ({
      actor, role:'resolver', at:day, ref:`jira:issue:${i}` as const, projectKey:'FIN', components:[], labels:[], linkedTo:[],
    })),
    health: { teamworkGraph:'empty', confluence:'not-connected', historyItems:3, notes:[], candidates:2 },
  };
}
beforeEach(() => {
  mock.records.clear(); mock.current = 'owner'; mock.hidden = false; mock.comments.length = 0;
  mock.signals.mockReset().mockResolvedValue(bundle());
});

describe('personal desk through the real resolver registry and live ports', () => {
  it('keeps draft inert, routes only the accepted choice, supports undo and stops on cancellation', async () => {
    const a = await save();
    expect((await save()).id).toBe(a.id);
    const map = await compute(a.id);
    expect(map.assignments.find(c => c.topic === 'project:FIN')?.cover).toBe('finance');
    expect(map.people?.map(p => p.displayName)).toContain('BACKUP');
    expect(mock.signals).toHaveBeenCalledWith(expect.objectContaining({ subject:'owner', actor:undefined }));
    expect((await mention()).status).toBe('ignored');
    expect(await livePorts().coverMap(a.id)).toBeNull();
    const {version} = await decide(a.id, map.version, [{topic:'project:FIN',cover:'backup'}]);
    expect((await board()).absences[0]).toMatchObject({status:'active',coverMapVersion:version});
    expect((await compute(a.id)).version).toBe(version);
    await expect(decide(a.id, map.version)).rejects.toMatchObject({ code: 'conflict' });
    await expect(save()).rejects.toMatchObject({ code: 'conflict' });
    expect((await mention()).status).toBe('caught');
    expect((await mention()).status).toBe('duplicate');
    const [e] = await events(a.id);
    expect(e).toMatchObject({ cover:'backup', result:'replied', absenceId:a.id });
    expect(mock.comments).toHaveLength(1);
    await expect(getResolver('cover.undo')!({eventId:e.id}, other)).rejects.toMatchObject({code:'not-found'});
    mock.hidden = true;
    expect(await events(a.id)).toEqual([]);
    await expect(getResolver('cover.undo')!({eventId:e.id}, owner)).rejects.toMatchObject({code:'not-found'});
    mock.hidden = false;
    await getResolver('cover.undo')!({eventId:e.id}, owner);
    expect(mock.comments).toHaveLength(0);
    await cancel(a.id);
    expect(await livePorts().coverMap(a.id)).toBeNull();
    expect((await mention()).status).toBe('ignored');
    expect((await events())[0].result).toBe('undone');
    await expect(decide(a.id,version)).rejects.toMatchObject({code:'conflict'});
  });

  it('enforces the signed-in caller for saves, drafts, choices and the history', async () => {
    await expect(save(input,other)).rejects.toMatchObject({code:'permission'});
    await expect(save(input,{...owner,actor:'app'})).rejects.toMatchObject({code:'permission'});
    await expect(events(undefined,{...owner,accountId:''})).rejects.toMatchObject({code:'permission'});
    const a = await save();
    const map = await compute(a.id);
    for (const attempt of [() => compute(a.id,other), () => getResolver('cover.get')!({absenceId:a.id},other),
      () => decide(a.id,map.version,[],other), () => cancel(a.id,other), () => events(a.id,other)]) {
      await expect(attempt()).rejects.toMatchObject({code:'not-found'});
    }
    mock.current = 'finance';
    const b = await board(other);
    expect(b.absences).toHaveLength(0);
    expect(b.people.map(p => p.accountId)).toEqual(['finance','owner','backup']);
  });

  it('rejects invalid dates, delegated approvals, unlisted candidates and attempts to supply a version', async () => {
    for (const edit of [{from:'2099-02-29'}, {to:addDays(day,366)}, {to:addDays(day,-1)}, {coverMapVersion:1},
      {policy:{ ...input.policy, pass:{...input.policy.pass, approval:'add-approver' as const} }}]) {
      await expect(save({...input,...edit})).rejects.toMatchObject({code:'invalid-input'});
    }
    const a = await save();
    const map = await compute(a.id);
    for (const cover of ['owner','bot','unknown']) {
      await expect(decide(a.id,map.version,[{topic:'project:FIN',cover}])).rejects.toMatchObject({code:'invalid-input'});
      await expect(decide(a.id,map.version,[{topic:'other',cover}])).rejects.toMatchObject({code:'invalid-input'});
    }
    expect(await livePorts().absencesToday()).toHaveLength(0);
  });

  it('replacing a draft invalidates its choices, and fallback still works with no history', async () => {
    const a = await save();
    const map = await compute(a.id);
    const b = await save({...input, id:a.id, to:addDays(day,8)});
    await expect(decide(a.id,map.version)).rejects.toMatchObject({code:'not-found'});
    mock.signals.mockResolvedValue({...bundle(), activity:[], people:[mock.users[0]]});
    const cold = await compute(b.id);
    expect(cold.assignments).toHaveLength(0);
    await decide(b.id,cold.version,[{topic:'other', cover:'finance'}]);
    await mention();
    expect((await events(b.id))[0].cover).toBe('finance');
  });

  it('preserves large maps and runs the developer desk check without writing data', async () => {
    const out: {value?:unknown} = {};
    await getJob('check:desk')!({query:{as:['owner']},out},{installContext:'jira/site1'});
    expect(out.value).toMatchObject({selfFirst:true, candidates:2,missingNames:0});
    expect(mock.records.size).toBe(0);
    const map = buildCoverMap(bundle());
    map.health.notes = ['long'.repeat(60000)];
    const encoded = encodeMap(map);
    expect(encoded).toHaveProperty('gzip');
    mock.records.set('covermap:test',encoded);
    expect(await readMap('test')).toEqual(map);
  });
});

