// Per-task proposals for the Hand off window, keep-with-owner by exclusivity, and rebalance() for live changes.

import type { CandidateScore, Evidence, Exclusivity, ItemRef, PlanRow, SignalBundle, WeekLoad, WorkItem } from '../types';
import { byString, compareWork, createContext, round, type EngineContext, type EngineOptions } from './context';
import { dayOf, minDate, workingDays } from './dates';
import { baselineLoads, pressure, weight, withItems } from './load';
import { plural, reasonText } from './reasons';
import {
  awayPhrase,
  candidatesOf,
  coworkTable,
  flatCoworkLines,
  normaliser,
  similarEvidence,
  similarToItem,
  similarToTopic,
  standingExclusion,
  tellingCowork,
  WEIGHTS,
  type Exclusion,
} from './score';
import { buildTopics, resolveTopic, tagLabelsOf } from './topics';

/** Keep with owner: share of the item's context only the owner touched, how many items that needs, and the experience that overrides it. */
export const KEEP = { exclusivity: 0.7, minItems: 3, candidateItems: 2 } as const;

export interface HandoffProposal {
  rows: PlanRow[];
  loads: Record<string, WeekLoad>; // baseline before this plan
}

/** Proposals for the subject's open work, in due-date order; each proposal adds its weight to the receiver before the next row. */
export function proposeHandoff(bundle: SignalBundle, opts: EngineOptions = {}): HandoffProposal {
  const ctx = createContext(bundle, opts);
  const env = environment(ctx);
  const { loads, added } = env;

  const rows: PlanRow[] = [];
  for (const item of [...ctx.openOf(ctx.subject.accountId)].sort(compareWork)) {
    const { topic, candidates, exclusivity, strongest } = scoreItem(ctx, env, item);
    const best = candidates.find((c) => !c.excluded);
    const keep = !!best && exclusivity.score >= KEEP.exclusivity && exclusivity.total >= KEEP.minItems && strongest < KEEP.candidateItems;

    let proposal: PlanRow['proposal'];
    if (keep) {
      const ev = keepEvidence(ctx, exclusivity);
      proposal = { to: null, evidence: ev, text: reasonText(ev) };
    } else if (!best) {
      const ev: Evidence[] = [nobodyEvidence(ctx, candidates)];
      proposal = { to: null, evidence: ev, text: reasonText(ev) };
    } else {
      proposal = { to: best.accountId, evidence: best.evidence, text: reasonText(best.evidence) };
      const list = added.get(best.accountId) ?? [];
      list.push({ ref: item.ref, due: item.due });
      added.set(best.accountId, list);
    }
    rows.push({
      rowId: item.ref,
      item,
      topic,
      proposal,
      candidates,
      exclusivity,
      decision: { to: proposal.to, selected: proposal.to !== null, changedByUser: false },
    });
  }
  return { rows, loads };
}

interface Env {
  topics: ReturnType<typeof buildTopics>;
  tags: Set<string>;
  cowork: ReturnType<typeof coworkTable>;
  flat: Set<string>;
  pool: ReturnType<typeof candidatesOf>;
  loads: Record<string, WeekLoad>;
  added: Map<string, { ref: ItemRef; due?: string }[]>;
}

function environment(ctx: EngineContext): Env {
  const cowork = coworkTable(ctx);
  return {
    topics: buildTopics(ctx),
    tags: tagLabelsOf(ctx),
    cowork,
    flat: flatCoworkLines(cowork),
    pool: candidatesOf(ctx),
    loads: baselineLoads(ctx),
    added: new Map(),
  };
}

/** Every candidate for one item, scored, with exclusions kept and the reason each would carry. */
function scoreItem(ctx: EngineContext, env: Env, item: WorkItem) {
  const { topics, tags, cowork, flat, pool, loads, added } = env;
  const topic = resolveTopic(item, topics);
  const topicName = topics.find((t) => t.ref === topic)?.name ?? item.projectKey ?? 'this work';
  const simTopic = topic === 'other' && item.projectKey ? (`project:${item.projectKey}` as const) : topic;
  const end = ctx.bundle.period.to;
  const windowEnd = item.due ? minDate(maxOf(item.due, ctx.today), end) : end;
  const days = workingDays(ctx.today, windowEnd, ctx.holidays);
  const before = (id: string) => (loads[id]?.weighted ?? 0) + sumWeights(added.get(id), ctx.today);

  const base = pool.map((p) => {
    const id = p.accountId;
    const standing = standingExclusion(ctx, p, undefined, item.projectKey);
    const awayDays = days.filter((d) => ctx.isAway(id, d));
    const awayOnDue = item.due ? ctx.isAway(id, item.due) : false;
    const share = days.length ? awayDays.length / days.length : 0;
    const away: Exclusion | undefined =
      !standing && (awayOnDue || share > 0.5) ? { why: 'away', detail: awayPhrase(ctx, id, awayDays.length ? awayDays : [item.due!]) } : undefined;
    const sim = similarToItem(ctx, id, item, tags);
    const inTopic = similarToTopic(ctx, id, simTopic);
    return { id, excluded: standing ?? away, awayDays, share, sim, inTopic, knows: inTopic.count > 0 || sim.linked.length > 0, cow: cowork.get(id)! };
  });
  const eligible = base.filter((b) => !b.excluded);
  const nSim = normaliser(eligible.map((b) => b.sim.raw));
  const nCow = normaliser(eligible.map((b) => b.cow.raw));
  const lightest = Math.min(...eligible.map((b) => before(b.id)));

  const candidates: CandidateScore[] = base.map((b) => {
    const baseLoad = loads[b.id] ?? { accountId: b.id, weighted: 0, dueThisWeek: 0, items: [] };
    const after = withItems(baseLoad, [...(added.get(b.id) ?? []), { ref: item.ref, due: item.due }], ctx.today);
    const loadP = pressure(after.weighted);
    const simN = b.excluded ? 0 : nSim(b.sim.raw);
    const cowN = b.excluded ? 0 : nCow(b.cow.raw);
    const score = b.excluded ? 0 : round(WEIGHTS.similar * simN + WEIGHTS.cowork * cowN - WEIGHTS.load * loadP - WEIGHTS.away * b.share);
    const fromPlan = (added.get(b.id) ?? []).length;
    const { telling, flat: flatLines } = tellingCowork(b.cow, flat);
    const similar = similarEvidence(ctx, b.id, simTopic, topicName, b.inTopic);
    const evidence = rowEvidence(ctx, b.id, item, similar, b.sim.linked.map((r) => r.ref), [...telling, ...flatLines], telling.length, after, fromPlan, before(b.id) <= lightest && eligible.length > 1, b.awayDays);
    return { accountId: b.id, score, similar: simN, cowork: cowN, loadAfter: loadP, evidence, ...(b.excluded ? { excluded: b.excluded } : {}) };
  });
  // Those who have done this kind of work (or work linked to it) come first; then the score; then accountId.
  const knows = new Map(base.map((b) => [b.id, b.knows] as const));
  candidates.sort(
    (a, b) =>
      (a.excluded ? 1 : 0) - (b.excluded ? 1 : 0) ||
      (knows.get(a.accountId) ? 0 : 1) - (knows.get(b.accountId) ? 0 : 1) ||
      b.score - a.score ||
      byString(a.accountId, b.accountId),
  );
  return { topic, candidates, exclusivity: exclusivityOf(ctx, item), strongest: Math.max(0, ...eligible.map((b) => b.inTopic.count + b.sim.linked.length)) };
}

/**
 * Rank everyone for one item (the proof backtest, «route this item» from the agent). With `asOf`, only activity
 * before that moment counts, so a past decision is replayed with what was known then. The item's owner is the subject.
 */
export function rankForItem(bundle: SignalBundle, item: WorkItem, opts: EngineOptions & { asOf?: string } = {}): CandidateScore[] {
  const sliced: SignalBundle = {
    ...bundle,
    subject: item.owner || bundle.subject,
    activity: opts.asOf ? bundle.activity.filter((a) => a.at < opts.asOf!) : bundle.activity,
  };
  const ctx = createContext(sliced, opts);
  return scoreItem(ctx, environment(ctx), item).candidates;
}

const maxOf = (a: string, b: string) => (a >= b ? a : b);

function sumWeights(list: { due?: string }[] | undefined, today: string): number {
  return (list ?? []).reduce((s, x) => s + weight(x.due, today), 0);
}

/** Share of the item and its context that only the owner touched. Untouched refs (nothing known) do not count as the owner's. */
export function exclusivityOf(ctx: EngineContext, item: WorkItem): Exclusivity {
  const refs = [...new Set<ItemRef>([item.ref, ...item.context])].sort(byString);
  const known = refs.filter((r) => ctx.touchedBy(r).size > 0);
  const ownerOnly = known.filter((r) => [...ctx.touchedBy(r)].every((who) => who === item.owner));
  const score = known.length ? round(ownerOnly.length / known.length, 2) : 0;
  const out: Exclusivity = { score, ownerOnly: ownerOnly.length, total: known.length, items: ownerOnly };
  if (ctx.rampUpMedianDays !== undefined) out.rampUpDays = Math.max(1, Math.round(ctx.rampUpMedianDays * (1 + score)));
  return out;
}

function keepEvidence(ctx: EngineContext, ex: Exclusivity): Evidence[] {
  const first = ctx.first(ctx.subject.accountId);
  const ev: Evidence[] = [
    {
      kind: 'exclusivity',
      value: ex.ownerOnly,
      phrase:
        ex.ownerOnly === ex.total
          ? `only ${first} worked on it and the ${plural(ex.total - 1, 'item', 'items')} linked to it`
          : `only ${first} worked on ${ex.ownerOnly} of the ${ex.total} items it is linked with`,
      items: ex.items,
      source: 'jira',
    },
  ];
  if (ex.rampUpDays !== undefined) ev.push({ kind: 'ramp-up', value: ex.rampUpDays, phrase: `about ${plural(ex.rampUpDays, 'day', 'days')} for anyone else to catch up`, items: [], source: 'locum' });
  return ev;
}

function nobodyEvidence(ctx: EngineContext, candidates: CandidateScore[]): Evidence {
  if (candidates.length === 0) return { kind: 'availability', value: 0, phrase: `nobody else on the team can take it`, items: [], source: 'locum' };
  const why = candidates.slice(0, 3).map((c) => `${ctx.first(c.accountId)} ${c.excluded?.detail ?? ''}`.trim());
  return { kind: 'availability', value: candidates.length, phrase: `nobody can take it: ${why.join(', ')}`, items: [], source: 'locum' };
}

function rowEvidence(
  ctx: EngineContext,
  id: string,
  item: WorkItem,
  similar: Evidence,
  linked: ItemRef[],
  cowork: Evidence[], // telling lines first
  telling: number,
  after: WeekLoad,
  fromPlan: number,
  isLightest: boolean,
  awayDays: string[],
): Evidence[] {
  // The strongest three first: similar work, linked context when there is any, co-work that tells people apart, then the week.
  const ev: Evidence[] = [similar];
  if (linked.length) ev.push({ kind: 'linked-context', value: linked.length, phrase: `worked on ${plural(linked.length, 'item', 'items')} linked to ${item.key ?? 'this one'}`, items: [...linked].sort(byString), source: 'jira' });
  if (telling > 0) ev.push(cowork[0]);
  ev.push(loadEvidence(after, fromPlan + 1, isLightest));
  ev.push(...cowork.slice(telling > 0 ? 1 : 0));
  if (awayDays.length) ev.push({ kind: 'availability', value: awayDays.length, phrase: awayPhrase(ctx, id, awayDays), items: [], source: 'locum' });
  return ev;
}

/**
 * The receiver's week with this handoff: «2 due this week, 1 handed over in this plan»; «lightest week: …» for the
 * least loaded of the people who can take the row. `fromPlan` counts this plan's items for them, this row included.
 */
export function loadEvidence(after: WeekLoad, fromPlan: number, isLightest = false): Evidence {
  const due = after.dueThisWeek;
  let phrase = due === 0 ? 'nothing due this week' : `${due} due this week`;
  if (fromPlan > 0) phrase += `, ${fromPlan} handed over in this plan`;
  if (isLightest) phrase = `lightest week: ${phrase}`;
  return { kind: 'load', value: due, phrase, items: after.items.map((i) => i.ref), source: 'jira' };
}

// ---------- rebalance ----------

export interface RowChange {
  rowId: ItemRef;
  to: string | null;
  selected: boolean;
}

export interface Rebalanced {
  rows: PlanRow[];
  /** Everyone's week with the selected rows of this plan added (fromThisPlan marks them). */
  loads: Record<string, WeekLoad>;
  /** The reason for each row's current receiver: Locum's pick or the person's own. */
  picks: Record<string, { to: string | null; byUser: boolean; evidence: Evidence[]; text: string }>;
  warnings: { rowId?: ItemRef; accountId?: string; kind: 'excluded' | 'heavy' | 'not-scored'; text: string }[];
}

export const HEAVY = { weighted: 4, dueThisWeek: 6 } as const;

/**
 * Apply the manager's changes and recompute everyone's week live (pure; the Hand off window runs it in the browser).
 * `today` defaults to the plan's creation day.
 */
export function rebalance(
  plan: { rows: PlanRow[]; loads: Record<string, WeekLoad>; createdAt?: string },
  changes: RowChange[] = [],
  today: string = plan.createdAt ? dayOf(plan.createdAt) : new Date().toISOString().slice(0, 10),
): Rebalanced {
  const byRow = new Map(changes.map((c) => [c.rowId, c] as const));
  const rows = plan.rows.map((r) => {
    const ch = byRow.get(r.rowId);
    if (!ch) return r;
    const changedByUser = ch.to !== r.proposal.to;
    return { ...r, decision: { to: ch.to, selected: ch.selected, changedByUser } };
  });

  const added = new Map<string, { ref: ItemRef; due?: string }[]>();
  for (const r of rows) {
    if (!r.decision.selected || !r.decision.to) continue;
    const list = added.get(r.decision.to) ?? [];
    list.push({ ref: r.rowId, due: r.item.due });
    added.set(r.decision.to, list);
  }
  const loads: Record<string, WeekLoad> = {};
  for (const id of Object.keys(plan.loads).sort(byString)) loads[id] = withItems(plan.loads[id], added.get(id) ?? [], today);
  for (const [id, list] of added) if (!loads[id]) loads[id] = withItems({ accountId: id, weighted: 0, dueThisWeek: 0, items: [] }, list, today);

  const lightest = Math.min(...Object.values(loads).map((l) => l.weighted));
  const picks: Rebalanced['picks'] = {};
  const warnings: Rebalanced['warnings'] = [];
  for (const r of rows) {
    const to = r.decision.to;
    if (!to) {
      picks[r.rowId] = { to: null, byUser: r.decision.changedByUser, evidence: r.proposal.to === null ? r.proposal.evidence : [], text: r.proposal.to === null ? r.proposal.text : '' };
      continue;
    }
    const cand = r.candidates.find((c) => c.accountId === to);
    if (!cand) warnings.push({ rowId: r.rowId, kind: 'not-scored', text: 'Locum has no history for this person on this site' });
    if (cand?.excluded) warnings.push({ rowId: r.rowId, accountId: to, kind: 'excluded', text: cand.excluded.detail });
    const fromPlan = (added.get(to) ?? []).length;
    const load = loads[to];
    const evidence = (cand?.evidence ?? []).map((e) => (e.kind === 'load' && load ? loadEvidence(load, fromPlan, load.weighted <= lightest) : e));
    picks[r.rowId] = { to, byUser: r.decision.changedByUser, evidence, text: reasonText(evidence) };
  }
  for (const [id, list] of [...added].sort((a, b) => byString(a[0], b[0]))) {
    const l = loads[id];
    if (l.weighted >= HEAVY.weighted || l.dueThisWeek >= HEAVY.dueThisWeek) {
      warnings.push({ accountId: id, kind: 'heavy', text: `${l.dueThisWeek} due this week after this handoff (${list.length} from it)` });
    }
  }
  return { rows, loads, picks, warnings };
}
