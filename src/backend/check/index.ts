// 02.1.2 Judge-path check, server side. Owner: lead-tech.
// Each step is a job `check:<step>` run by the development-only web trigger `locum-check`
// (src/backend/index.ts onCheck). A step either proves its part of the judge path on the live site,
// throws with a readable reason, or reports `pending` when the feature it needs has not landed.
// scripts/check-judge-path.mjs calls the steps in order. LOCUM_FAULT (development variable) lets
// features break one rule on purpose so the check can be proven to catch it.
import { defineJob, getResolver, jiraApi, listByPrefix, kvs } from '../platform';
import type { CallContext } from '../platform';
import type { CoverEvent, ResolverName } from '../../shared/types';

type Out = { value?: Record<string, unknown> };
type Body = { query: Record<string, string[]>; out: Out };

const q = (b: Body, k: string) => b.query[k]?.[0];

/** The check acts as the person who runs it (offline impersonation), so it sees what a judge sees. */
function ctxFrom(b: Body, context: any): CallContext {
  const cloudId = String(context?.installContext || '').split('/').pop() || '';
  const as = q(b, 'as') || '';
  return { accountId: as, actor: as || 'app', cloudId };
}

class Pending extends Error {}

async function callResolver<N extends ResolverName>(name: N, payload: any, ctx: CallContext) {
  const fn = getResolver(name);
  if (!fn) throw new Pending(`${name} not built yet`);
  return fn(payload, ctx);
}

function step(name: string, fn: (b: Body, ctx: CallContext) => Promise<Record<string, unknown>>) {
  defineJob(`check:${name}`, async (body, context) => {
    const b = body as unknown as Body;
    try {
      b.out.value = await fn(b, ctxFrom(b, context));
    } catch (e) {
      if (e instanceof Pending) {
        b.out.value = { pending: true, message: e.message };
        return;
      }
      throw e;
    }
  });
}

step('ping', async (_b, ctx) => {
  const me = await jiraApi.get(ctx.accountId || 'app', '/rest/api/3/myself');
  return { as: me.displayName, accountType: me.accountType, fault: process.env.LOCUM_FAULT || null };
});

step('health', async (_b, ctx) => ({ health: await callResolver('site.health', {}, ctx) }));

step('sample', async (_b, ctx) => {
  let s = await callResolver('sample.status', {}, ctx);
  if (!s || s.status === 'removed' || s.status === 'failed') s = await callResolver('sample.create', {}, ctx);
  if (s.status !== 'ready') return { waiting: true, status: s.status, progress: s.progress };
  if (s.people.length < 4) throw new Error(`sample has ${s.people.length} people, needs at least 4`);
  return { projectKey: s.projectKey, people: s.people.length, scenarioAbsenceId: s.scenarioAbsenceId };
});

step('mark-out', async (_b, ctx) => {
  const s = await callResolver('sample.status', {}, ctx);
  if (!s?.scenarioAbsenceId) throw new Pending('sample scenario absence not ready');
  const map = await callResolver('cover.compute', { absenceId: s.scenarioAbsenceId }, ctx);
  const covered = map.assignments.filter((a) => a.cover);
  if (!covered.length) throw new Error('cover map has no covered topic');
  if (covered.some((a) => !a.evidence.length || !a.evidence.some((e) => e.items.length))) throw new Error('a cover has no evidence with items');
  const again = await callResolver('cover.compute', { absenceId: s.scenarioAbsenceId }, ctx);
  const same = JSON.stringify(again.assignments.map((a) => [a.topic, a.cover])) === JSON.stringify(map.assignments.map((a) => [a.topic, a.cover]));
  if (!same) throw new Error('same input gave a different cover map');
  return { topics: map.topics.length, covered: covered.length, gaps: map.assignments.length - covered.length };
});

/** Mentions the away scenario person on a sample issue as the check runner and waits for the CoverEvent. */
step('mention', async (b, ctx) => {
  const s = await callResolver('sample.status', {}, ctx);
  if (!s?.scenarioAbsenceId) throw new Pending('sample scenario absence not ready');
  const absence = await kvs.get<any>(`absence:${s.scenarioAbsenceId}`);
  if (!absence) throw new Pending('scenario absence not stored yet');
  const found = await jiraApi.get(ctx.accountId, `/rest/api/3/search/jql?jql=${encodeURIComponent(`project = ${s.projectKey} AND statusCategory != Done ORDER BY created DESC`)}&maxResults=1&fields=summary`);
  const issue = found.issues?.[0];
  if (!issue) throw new Error('no open sample issue to mention on');
  const firedAt = Date.now();
  await jiraApi.post(ctx.accountId, `/rest/api/3/issue/${issue.key}/comment`, {
    body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Judge-path check: can you look at this? ' }, { type: 'mention', attrs: { id: absence.accountId } }] }] },
  });
  const waitMs = Number(q(b, 'waitMs') || 45000);
  while (Date.now() - firedAt < waitMs) {
    const events = await listByPrefix<CoverEvent>(`cev:${s.scenarioAbsenceId}:`, 100);
    const hit = events.map((e) => e.value).find((e) => e.source.ref.includes(issue.id) && Date.parse(e.receivedAt) >= firedAt - 1000);
    if (hit) {
      const replied = hit.actions.some((a) => a.kind === 'reply' && (a.status === 'ok' || a.detail?.includes('already')));
      if (!replied) throw new Error(`CoverEvent without a reply: ${JSON.stringify(hit.actions)}`);
      if (!hit.cover) throw new Error('CoverEvent has no cover');
      return { issue: issue.key, latencyMs: hit.latencyMs, endToEndMs: Date.parse(hit.receivedAt) - firedAt, result: hit.result };
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`no CoverEvent within ${waitMs} ms for ${issue.key}`);
});

step('hand-off', async (_b, ctx) => {
  const s = await callResolver('sample.status', {}, ctx);
  if (!s?.scenarioAbsenceId) throw new Pending('sample scenario absence not ready');
  const plan = await callResolver('plan.compute', { absenceId: s.scenarioAbsenceId, scope: ['issue'] }, ctx);
  if (plan.rows.length < 5) throw new Error(`plan has ${plan.rows.length} rows, expected at least 5`);
  const run1 = await callResolver('transfer.apply', { planId: plan.id, version: plan.version }, ctx);
  const run2 = await callResolver('transfer.apply', { planId: plan.id, version: plan.version }, ctx);
  if (run1.id !== run2.id) throw new Error('a repeated apply created a second run');
  return { planId: plan.id, rows: plan.rows.length, runId: run1.id };
});

step('return', async (_b, ctx) => {
  const s = await callResolver('sample.status', {}, ctx);
  if (!s?.scenarioAbsenceId) throw new Pending('sample scenario absence not ready');
  const pad = await callResolver('return.compute', { absenceId: s.scenarioAbsenceId }, ctx);
  const live = pad.rows.filter((r) => r.via === 'live').length;
  const handed = pad.rows.filter((r) => r.via === 'hand-off').length;
  if (!live) throw new Error('return pad lists no live catch');
  return { rows: pad.rows.length, live, handed };
});

step('remove', async (_b, ctx) => {
  const s = await callResolver('sample.remove', {}, ctx);
  return { status: s.status };
});
