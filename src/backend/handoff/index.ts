import { signedIn } from '../absence/store';
import { gzipSync, gunzipSync } from 'node:zlib';
import type { HandoffPlan, PlanRow } from '../../shared/types';
import { proposeHandoff, rebalance, type RowChange } from '../../shared/engine';
import { defineResolver, keys, kvs, LocumFailure, mapLimit, newId } from '../platform';
import { buildSignals } from '../signals/build';
import { actorOnly, check, locked, mine, validId, validPhase } from './guard';
import { findRun, runId, start } from './transfer';

type Header = Omit<HandoffPlan, 'rows'> & { chunks: number; edits: RowChange[] };
const life = { ttl: { unit: 'DAYS', value: 2 } } as const;

// Evidence on different rows often points to the same history. Keep immutable
// chunks small and write only the compact decision set when edits are made.
async function storePlan(plan: HandoffPlan) {
  const { rows, ...meta } = plan;
  const parts: string[] = [];
  function split(batch: PlanRow[]) {
    const encoded = gzipSync(JSON.stringify(batch)).toString('base64');
    if (encoded.length < 200000) parts.push(encoded);
    else {
      check(batch.length > 1, 'This issue has too much history. Open it in Jira instead.');
      const mid = Math.floor(batch.length / 2);
      split(batch.slice(0, mid));
      split(batch.slice(mid));
    }
  }
  for (let n = 0; n < rows.length; n += 50) split(rows.slice(n, n + 50));
  await mapLimit(parts, 4, (part, i) => kvs.set(keys.planRows(plan.id, i), part, life));
  await kvs.set<Header>(keys.plan(plan.id), { ...meta, chunks: parts.length, edits: [] }, life);
}

async function readPlan(planId: string, actor: string, version?: number) {
  validId(planId);
  const header = await kvs.get<Header>(keys.plan(planId));
  if (!header) throw new LocumFailure('not-found', 'This plan has expired. Open a new handoff.');
  actorOnly(header.owner, actor);
  if (version !== undefined && version !== header.version) throw new LocumFailure('conflict', 'This plan changed. Reload it before handing off.');
  const { chunks, edits, ...plan } = header;
  const parts = await mapLimit(Array.from({ length: chunks }, (_, i) => i), 4, async i => {
    const part = await kvs.get<string>(keys.planRows(planId, i));
    if (!part) throw new LocumFailure('not-found', 'This plan has expired. Open a new handoff.');
    return JSON.parse(gunzipSync(Buffer.from(part, 'base64')).toString()) as PlanRow[];
  });
  const { rows } = rebalance({ ...plan, rows: parts.flat() }, edits);
  return { header, plan: { ...plan, rows } };
}

function allowed(row: PlanRow, to: string | null, owner: string) {
  return to && to !== owner && row.item.owner === owner && row.item.writable &&
    row.candidates.some(c => !c.excluded && c.accountId === to);
}

defineResolver('plan.compute', async ({ absenceId, scope }, ctx) => {
  check(Array.isArray(scope) && scope.length === 1 && scope[0] === 'issue', 'Only Jira issues can be handed off.');
  const started = Date.now();
  const a = await mine(absenceId, signedIn(ctx));
  validPhase(a, false);
  const period = { from: a.from, to: a.to };
  const bundle = await buildSignals({ subject: a.accountId, actor: ctx.actor, cloudId: ctx.cloudId, period, budgetMs: 15000 });
  const { rows, loads } = proposeHandoff(bundle);
  const plan: HandoffPlan = {
    id: newId('plan'), version: 1, absenceId, owner: a.accountId, period,
    createdBy: ctx.accountId, createdAt: new Date().toISOString(), computedMs: Date.now() - started,
    health: bundle.health, rows, loads, status: 'draft',
  };
  if (rows.length >= 100) plan.health.notes.push('Review this batch first. Refresh after handing off to find more issues.');
  await storePlan(plan);
  return plan;
});

defineResolver('plan.get', async ({ planId }, ctx) => {
  const { plan } = await readPlan(planId, signedIn(ctx));
  const state = await findRun(runId(plan.absenceId, plan.id, plan.version), ctx.accountId);
  if (state) plan.status = !state.run.finishedAt ? 'applying' :
    state.run.counts.verified === state.transfers.length ? 'applied' : 'partial';
  return plan;
});

defineResolver('plan.decide', async ({ planId, version, changes }, ctx) => locked(planId, async () => {
  check(Number.isSafeInteger(version) && Array.isArray(changes), 'Reload the handoff to edit it.');
  const { plan, header } = await readPlan(planId, signedIn(ctx), version);
  validPhase(await mine(plan.absenceId, ctx.accountId), false);
  if (await findRun(runId(plan.absenceId, plan.id, version), ctx.accountId))
    throw new LocumFailure('conflict', 'This plan was submitted. Open a new handoff to make changes.');
  const seen = new Set<string>();
  check(changes.length <= plan.rows.length, 'Only choose rows in this plan.');
  for (const c of changes) {
    const row = plan.rows.find(r => r.rowId === c?.rowId);
    check(row && !seen.has(row.rowId) && typeof c.selected === 'boolean', 'Choose each issue in this plan only once.');
    check(c.to === null || allowed(row, c.to, plan.owner), 'Choose an available colleague or leave this with yourself.');
    seen.add(row.rowId);
  }
  const { rows } = rebalance(plan, changes);
  header.edits = rows.map(({ rowId, decision: { to, selected } }) => ({ rowId, to, selected: selected && !!to }));
  header.version++;
  await kvs.set(keys.plan(planId), header, life);
  return { version: header.version };
}));

defineResolver('transfer.apply', async ({ planId, version }, ctx) => locked(planId, async () => {
  check(Number.isSafeInteger(version), 'Reload the handoff to confirm your selection.');
  const { plan } = await readPlan(planId, signedIn(ctx), version);
  const a = await mine(plan.absenceId, ctx.accountId);
  const selected = plan.rows.filter(row => row.decision.selected && row.decision.to);
  const rows = selected.map(row => {
    const to = row.decision.to;
    check(to && allowed(row, to, ctx.accountId), 'Review the selected colleagues before handing off.');
    return { ref: row.rowId, from: ctx.accountId, to, status: row.item.status };
  });
  check(a.from === plan.period.from && a.to === plan.period.to, 'Your dates changed. Reopen the handoff.');
  return start(a, planId, version, rows, false);
}));
