import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Absence, CoverEvent, ItemRef, SignalBundle } from '../../src/shared/types';

const state = vi.hoisted(() => ({
  db: new Map<string, any>(),
  jobs: [] as { body: Record<string, unknown> }[],
  owners: new Map<string, string>(),
  closed: new Set<string>(),
  denied: new Set<string>(),
  mismatch: new Set<string>(),
  comments: [] as string[],
  assignments: [] as string[],
  events: [] as CoverEvent[],
  size: 3,
  throttle: false,
  lag: false,
  noteDenied: false,
}));

vi.mock('@forge/events', () => ({
  Queue: class { async push(message: any) { state.jobs.push(message); } },
}));
vi.mock('@forge/kvs', () => ({
  WhereConditions: { beginsWith: (v: string) => v },
  kvs: {
    set: async (k: string, v: unknown, o?: { keyPolicy?: string }) => {
      if (o?.keyPolicy === 'FAIL_IF_EXISTS' && state.db.has(k)) throw new Error('exists');
      state.db.set(k, JSON.parse(JSON.stringify(v)));
    },
    get: async (k: string) => structuredClone(state.db.get(k)),
    delete: async (k: string) => { state.db.delete(k); },
    query: () => ({
      where: (_: string, prefix: string) => ({
        limit: () => ({
          getMany: async () => ({
            results: state.lag ? [] : [...state.db].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => ({ key, value })),
          }),
        }),
      }),
    }),
  },
}));

vi.mock('../../src/backend/signals/build', () => ({
  buildSignals: async (): Promise<SignalBundle> => ({
    builtAt: '2026-12-20T12:00:00Z', site: { cloudId: 'x', timeZone: 'UTC', baseUrl: '' },
    subject: 'me', period: { from: '2026-12-21', to: '2026-12-28' },
    people: ['me', 'ben', 'alice', 'inactive'].map(id => ({ accountId: id, displayName: id, active: id !== 'inactive' })),
    activity: [], coWork: [], absences: [], assignable: { FIN: ['me','ben','alice'] },
    health: { teamworkGraph: 'empty', confluence: 'not-connected', historyItems: 0, candidates: 2, notes: [] },
    openWork: Array.from({ length: state.size }, (_, i) => ({
      ref: ref(i + 1), owner: 'me', kind: 'issue', title: 'Case ' + i, key: 'FIN-' + (i + 1), status: 'Open',
      excerpt: 'Description', projectKey: 'FIN', components: [], labels: [], context: [], writable: true, url: '',
    })),
  }),
}));

function jiraIssue(id: string) {
  return {
    id, key: 'FIN-' + id, fields: {
      summary: 'Request ' + id, assignee: { accountId: state.owners.get(id) },
      status: { name: state.closed.has(id) ? 'Closed' : 'Open', statusCategory: { key: state.closed.has(id) ? 'done' : 'new' } },
      comment: { comments: [{ created: '2018-01-19', author: { accountId: 'old' } }, { created: '2088-01-19', author: { accountId: 'alice' } }] },
    },
  };
}

vi.mock('@forge/api', () => ({
  assumeTrustedRoute: (path: string) => path,
  default: {
    asUser: (actor?: string) => ({
      requestJira: async (path: string, init: any) => {
        const reply = (body: unknown, status = 200) => ({ ok: status < 300, status, text: async () => JSON.stringify(body) });
        const payload = init.body && JSON.parse(init.body);
        if (path === '/rest/api/3/search/jql') return reply({ issues: payload.jql.match(/[0-9]+/g).map(jiraIssue) });
        const id = path.split('/')[5].split('?')[0];
        if (actor === undefined && init.method === 'GET') return reply(jiraIssue(id));
        if (actor !== 'me') throw new Error('Worker must act as owner');
        if (state.denied.has(id)) return reply({}, 403);
        if (state.throttle) { state.throttle = false; return reply({}, 429); }
        if (path.includes('properties/locum.handoff')) return reply({ value: {} });
        if (path.endsWith('/assignee') && init.method === 'PUT') {
          state.assignments.push(id);
          if (!state.mismatch.has(id)) state.owners.set(id, payload.accountId);
          return reply({}, 204);
        }
        if (path.endsWith('/comment') && init.method === 'POST') {
          if (state.noteDenied) return reply({}, 403);
          state.comments.push(id);
          return reply({ id: 'cm-' + id }, 201);
        }
        if (init.method === 'GET') return reply(jiraIssue(id));
        throw new Error('Unexpected route ' + path);
      },
    }),
  },
}));

import { defineResolver, getJob, getResolver, keys } from '../../src/backend/platform';
import '../../src/backend/handoff';
import '../../src/backend/giveback';

defineResolver('cover.events', async () => state.events);

const ctx = { accountId: 'me', cloudId: 'x' };
const stranger = { ...ctx, accountId: 'other' };
const absenceId = 'abs_demo';
const ref = (index: number): ItemRef => ('jira:issue:' + index) as ItemRef;
const absence = () => state.db.get(keys.absence(absenceId)) as Absence;
const compute = () => getResolver('plan.compute')!({ absenceId, scope: ['issue'] }, ctx);
const submit = (planId: string, version = 1) => getResolver('transfer.apply')!({ planId, version }, ctx);
const runJob = (idx = 0) => getJob('locum-move')!(state.jobs[idx].body, {});
const status = (runId: string) => getResolver('transfer.status')!({ runId }, ctx);
const pad = () => getResolver('return.compute')!({ absenceId }, ctx);
const take = (version: number, rowIds?: ItemRef[]) => getResolver('return.apply')!({ absenceId, version, rowIds }, ctx);

beforeEach(() => {
  state.size = 3;
  state.lag = false; state.noteDenied = false;
  state.throttle = false;
  state.db.clear();
  state.db.set(keys.absence(absenceId), { id: absenceId, accountId: 'me', createdBy: 'me', status: 'active', from: '2026-12-20', to: '2099-01-01', coverMapVersion: 1 });
  state.owners = new Map([['1','me'],['2','me'],['3','me']]);
  state.assignments = []; state.comments = []; state.events = []; state.jobs = [];
  state.closed.clear(); state.denied.clear(); state.mismatch.clear();
});

describe('Self-service Jira handoff', () => {
  it('saves decisions, rejects stale edits, transfers only selected rows and deduplicates concurrent submissions and replayed jobs', async () => {
    const plan = await compute();
    const planId = plan.id;
    const decision = { planId, version: plan.version, changes: [
      { rowId: ref(1), to: 'ben', selected: true },
      { rowId: ref(2), to: 'alice', selected: false },
      { rowId: ref(3), to: null, selected: true },
    ] };
    const { version } = await getResolver('plan.decide')!(decision, ctx);
    await expect(getResolver('plan.decide')!(decision, ctx)).rejects.toMatchObject({ code: 'conflict' });
    await expect(submit(planId)).rejects.toMatchObject({ code: 'conflict' });
    const [a,b] = await Promise.all([submit(planId, version), submit(planId, version)]);
    expect(a.id).toBe(b.id);
    expect(state.jobs).toHaveLength(1);
    await runJob(); await runJob();
    expect(state.assignments).toEqual(['1']);
    expect(state.comments).toEqual(['1']);
    expect(state.owners.get('1')).toBe('ben');
    expect((await status(a.id)).transfers[0].readBack).toMatchObject({ expected: 'ben', actual: 'ben' });
    expect((await getResolver('plan.get')!({ planId }, ctx)).status).toBe('applied');
    await expect(getResolver('plan.decide')!({ ...decision, version }, ctx)).rejects.toMatchObject({ code: 'conflict' });
  });

  it('rejects invalid receivers, other actors, and absence cancellation between queue and execution', async () => {
    const { id: planId, version } = await compute();
    for (const to of ['inactive', 'me', 'unrelated']) {
      await expect(getResolver('plan.decide')!({ planId, version, changes: [{ rowId: ref(1), to, selected: true }] }, ctx)).rejects.toMatchObject({ code: 'invalid-input' });
    }
    await expect(getResolver('plan.get')!({ planId }, stranger)).rejects.toMatchObject({ code: 'permission' });
    await expect(getResolver('transfer.apply')!({ planId, version }, stranger)).rejects.toMatchObject({ code: 'permission' });
    const run = await submit(planId);
    await expect(getResolver('transfer.status')!({ runId: run.id }, stranger)).rejects.toMatchObject({ code: 'permission' });
    absence().status = 'cancelled';
    await runJob();
    expect(state.assignments).toEqual([]);
    expect((await status(run.id)).run.counts.failed).toBe(3);
  });

  it('rejects unapproved cover and an actor mismatch, then skips stand-ins who left since planning', async () => {
    absence().coverMapVersion = undefined;
    await expect(compute()).rejects.toMatchObject({ code: 'conflict' });
    absence().coverMapVersion = 1;
    await expect(getResolver('plan.compute')!({ absenceId, scope: ['issue'] }, { ...ctx, actor: 'other' })).rejects.toMatchObject({ code: 'permission' });
    const plan = await compute();
    const run = await submit(plan.id);
    const { indexKey } = await import('../../src/backend/absence/store');
    const standIn = plan.rows[0].decision.to!;
    state.db.set(indexKey({ ...ctx, accountId: standIn }), [{ ...absence(), accountId: standIn, createdBy: standIn, from: '2000-01-01' }]);
    await runJob();
    expect((await status(run.id)).transfers[0].error?.code).toBe('conflict');
    expect(state.owners.get('1')).toBe('me');
  });

  it('checks stale owners, closed work and read-back mismatch', async () => {
    const run = await submit((await compute()).id);
    state.owners.set('1', 'outside');
    state.closed.add('2'); state.mismatch.add('3');
    await runJob();
    expect(state.assignments).toEqual(['3']);
    expect(state.comments).toEqual([]);
    expect((await status(run.id)).run.counts).toMatchObject({ failed: 2, mismatch: 1, verified: 0 });
  });

  it('retries only transient failures without replaying healthy rows', async () => {
    const run = await submit((await compute()).id);
    state.throttle = true;
    state.denied.add('3');
    await runJob();
    const bad = (await status(run.id)).transfers.find(t => t.error?.retryable)!;
    expect(bad.error?.code).toBe('rate-limit');
    await expect(getResolver('transfer.retry')!({ runId: run.id, rowIds: [ref(3)] }, ctx)).rejects.toMatchObject({ code: 'invalid-input' });
    await getResolver('transfer.retry')!({ runId: run.id, rowIds: [bad.rowId] }, ctx);
    await runJob(1);
    expect((await status(run.id)).run.counts).toMatchObject({ failed: 1, verified: 2 });
    expect(state.assignments.sort()).toEqual(['1','2']);
  });

  it('keeps verified ownership visible when notes fail and KVS prefix queries lag', async () => {
    state.noteDenied = true;
    state.lag = true;
    state.size = 1;
    const run = await submit((await compute()).id);
    await runJob(); await runJob();
    const transfer = (await status(run.id)).transfers[0];
    expect(transfer.status).toBe('verified');
    expect(transfer.error?.retryable).toBe(false);
    expect(state.assignments).toEqual(['1']);
    expect((await pad()).rows[0].proposal).toBe('give-back');
  });

  it('round-trips a large plan, with edits on both sides of a chunk boundary', async () => {
    state.size = 60;
    const { id: planId, version } = await compute();
    const changes = [1,60].map(n => ({ rowId: ref(n), to: 'alice', selected: false }));
    await getResolver('plan.decide')!({ planId, version, changes }, ctx);
    const { rows } = await getResolver('plan.get')!({ planId }, ctx);
    expect(rows).toHaveLength(60);
    expect(rows.filter(r => !r.decision.selected)).toHaveLength(2);
    for (let id = 4; id <= 60; id++) state.owners.set(String(id), 'me');
    const run = await submit(planId, version + 1);
    await runJob();
    expect((await status(run.id)).run.counts.verified).toBe(58);
    expect((await pad()).rows).toHaveLength(58);
  });
});

describe('Selective return', () => {
  it('combines verified assignments and live activity, protects mentions and changes after review', async () => {
    await submit((await compute()).id);
    await runJob();
    state.closed.add('1');
    state.owners.set('2','someone-else');
    const event = (id: number, assigned: boolean): CoverEvent => ({
      id: 'event-' + id, absenceId, absent: 'me', eventAt: '2026-12-22', receivedAt: '2026-12-22', latencyMs: 0,
      trigger: assigned ? 'assigned' : 'mentioned-comment', source: { ref: ref(id), threadRef: ref(id), url: '', title: 'Action' },
      topic: 'other', cover: 'ben', result: 'routed',
      actions: [{ kind: assigned ? 'assign' : 'watch', status: 'ok', before: 'me', after: 'ben' }],
    });
    state.events = [event(4, true), event(5, false), event(6, true)];
    for (const id of ['4','5','6']) state.owners.set(id,'ben');
    const { version, rows } = await pad();
    expect(rows.find(r => r.ref === ref(1))?.proposal).toBe('done');
    expect(rows.filter(r => r.decision.selected).map(r => r.ref)).toEqual([ref(3),ref(4),ref(6)]);
    expect(rows.find(r => r.ref === ref(3))?.whileAway.actors).toEqual(['alice']);
    await expect(take(version, [ref(3)])).rejects.toMatchObject({ code: 'conflict' });
    absence().status = 'cancelled';
    await expect(take(version)).rejects.toMatchObject({ code: 'invalid-input' });
    await expect(take(version, [ref(5)])).rejects.toMatchObject({ code: 'invalid-input' });
    await expect(getResolver('return.apply')!({ absenceId, version, rowIds: [ref(3)] }, stranger)).rejects.toMatchObject({ code: 'permission' });
    const run = await take(version, [ref(3),ref(4)]);
    expect((await take(version, [ref(4), ref(3)])).id).toBe(run.id);
    await expect(take(version, [ref(6)])).rejects.toMatchObject({ code: 'conflict' });
    state.owners.set('4','new-owner');
    await runJob(1);
    expect((await status(run.id)).run.counts).toMatchObject({ verified: 1, failed: 1 });
    expect(state.owners.get('3')).toBe('me');
    expect(state.owners.get('4')).toBe('new-owner');
    expect(state.owners.get('6')).toBe('ben');
    state.owners.set('3','ben');
    expect((await pad()).rows.filter(r => r.decision.selected).map(r => r.ref)).toEqual([ref(6)]);
  });
});

