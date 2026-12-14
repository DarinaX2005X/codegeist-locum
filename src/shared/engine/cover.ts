// The cover map for an absence: each topic of the person's work → the colleague who covers it, split by dates,
// with the evidence behind the pick and the runners-up with why they lost. The heart of Mark out and of live routing.

import type { CandidateScore, CoverAssignment, CoverMap, Evidence, ItemRef, SignalBundle, Topic, TopicRef } from '../types';
import { byString, createContext, round, type EngineContext, type EngineOptions } from './context';
import { addDays, dayOf, eachDay, isWorkingDay, rangeLabel, workingDays } from './dates';
import { loadDuring, pressure } from './load';
import { plural, reasonText } from './reasons';
import {
  awayPhrase,
  awayWorkingDays,
  candidatesOf,
  coworkTable,
  flatCoworkLines,
  normaliser,
  similarEvidence,
  tellingCowork,
  similarToTopic,
  standingExclusion,
  WEIGHTS,
  type CoworkSignal,
  type Exclusion,
  type SimilarSignal,
} from './score';
import { buildTopics, resolveTopic, topicKind, topicNoun, topicParts, type Topical } from './topics';

export interface CoverMapOptions extends EngineOptions {
  absenceId?: string;
  computedAt?: string;
  version?: number;
}

/** Keep-with-owner thresholds: share of the topic's items only the owner touched, and how many items that takes. */
export const HOLD = { exclusivity: 0.7, minItems: 3, candidateItems: 2 } as const;

interface Scored {
  id: string;
  score: number;
  sim: SimilarSignal;
  simN: number;
  cowN: number;
  loadP: number;
  awayDays: string[];
  awayShare: number;
  standing?: Exclusion;
  candidate: CandidateScore;
}

export function buildCoverMap(bundle: SignalBundle, opts: CoverMapOptions = {}): CoverMap {
  const ctx = createContext(bundle, opts);
  const { from, to } = bundle.period;
  const topics = buildTopics(ctx);
  const cowork = coworkTable(ctx);
  const flat = flatCoworkLines(cowork);
  const workDays = workingDays(from, to, ctx.holidays);
  const days = workDays.length ? workDays : eachDay(from, to);
  const pool = candidatesOf(ctx);
  const during = new Map(pool.map((p) => [p.accountId, loadDuring(ctx, p.accountId, from, to)] as const));
  const lightest = Math.min(...pool.filter((p) => p.active).map((p) => during.get(p.accountId)!.units));
  const spread = new Map<string, number>();
  const subjectFirst = ctx.first(ctx.subject.accountId);

  const scoreAll = (topic: TopicRef, topicName: string, projectKey: string | undefined, scope?: { projects: Set<string>; spaces: Set<string> }): Scored[] => {
    const base = pool.map((p) => {
      const standing = standingExclusion(ctx, p, topic, projectKey);
      const awayDays = days.filter((d) => ctx.isAway(p.accountId, d));
      return { p, standing, awayDays, sim: similarToTopic(ctx, p.accountId, topic, scope), cow: cowork.get(p.accountId)! };
    });
    const eligible = base.filter((b) => !b.standing);
    const nSim = normaliser(eligible.map((b) => b.sim.raw));
    const nCow = normaliser(eligible.map((b) => b.cow.raw));
    return base.map((b) => {
      const id = b.p.accountId;
      const load = during.get(id)!;
      const loadP = pressure(load.units + (spread.get(id) ?? 0));
      const awayShare = days.length ? b.awayDays.length / days.length : 0;
      const simN = b.standing ? 0 : nSim(b.sim.raw);
      const cowN = b.standing ? 0 : nCow(b.cow.raw);
      const score = b.standing ? 0 : round(WEIGHTS.similar * simN + WEIGHTS.cowork * cowN - WEIGHTS.load * loadP - WEIGHTS.away * awayShare);
      const excluded: Exclusion | undefined =
        b.standing ?? (awayShare > 0.5 ? { why: 'away', detail: awayPhrase(ctx, id, b.awayDays) } : undefined);
      const evidence = candidateEvidence(ctx, id, topic, topicName, b.sim, b.cow, flat, load, load.units <= lightest && pool.length > 1, b.awayDays, subjectFirst);
      const candidate: CandidateScore = { accountId: id, score, similar: simN, cowork: cowN, loadAfter: loadP, evidence, ...(excluded ? { excluded } : {}) };
      return { id, score, sim: b.sim, simN, cowN, loadP, awayDays: b.awayDays, awayShare, standing: b.standing, candidate };
    });
  };

  // People who have done this work come before people who have not, whatever their load: Locum picks who knows the topic.
  const ranked = (list: Scored[]) => list.filter((s) => !s.standing).sort(byRank);

  const assignments: CoverAssignment[] = [];
  for (const t of topics) {
    const [p0] = topicParts(t.ref);
    const kind = topicKind(t.ref);
    const projectKey = kind === 'component' || kind === 'project' ? p0 : undefined;
    const scored = scoreAll(t.ref, t.name, projectKey);
    const order = ranked(scored);
    // Who to ask if held work can't wait: the closest by the same topic, or by the project for a component.
    const helperOrder = () => (kind === 'component' ? ranked(scoreAll(`project:${p0}`, `${p0} work`, p0)) : order);
    const hold = holdEvidence(ctx, t, order, helperOrder);
    if (hold) {
      // The helper named in the reason leads the runners-up, so «if it can't wait» and the picker agree.
      const runners = runnersUp(scored, null);
      const i = hold.helper ? runners.findIndex((c) => c.accountId === hold.helper) : -1;
      if (i > 0) runners.unshift(...runners.splice(i, 1));
      assignments.push({ topic: t.ref, topicName: t.name, cover: null, from, to, evidence: hold.evidence, text: reasonText(hold.evidence), runnersUp: runners, changedByUser: false });
      continue;
    }
    const primary = order.find((s) => s.awayShare <= 0.5);
    const coverOnDay = (d: string): string | null => {
      if (primary && !ctx.isAway(primary.id, d)) return primary.id;
      const standIn = order.find((s) => !ctx.isAway(s.id, d));
      return standIn ? standIn.id : null;
    };
    const segments = segmentsOf(from, to, ctx.holidays, coverOnDay);
    for (const seg of segments) {
      const who = seg.cover ? scored.find((s) => s.id === seg.cover)! : undefined;
      let evidence: Evidence[];
      if (!who) evidence = [gapEvidence(ctx, t, scored, seg.from, seg.to)];
      else if (primary && who.id !== primary.id) {
        const primaryOut = awayWorkingDays(ctx, primary.id, seg.from, seg.to);
        evidence = [
          { kind: 'availability', value: primaryOut.length, phrase: `covers while ${ctx.first(primary.id)} is ${awayPhrase(ctx, primary.id, primaryOut)}`, items: [], source: 'locum' },
          ...who.candidate.evidence.filter((e) => e.kind !== 'availability'),
        ];
      } else evidence = who.candidate.evidence;
      assignments.push({
        topic: t.ref,
        topicName: t.name,
        cover: seg.cover,
        from: seg.from,
        to: seg.to,
        evidence,
        text: reasonText(evidence),
        runnersUp: runnersUp(scored, seg.cover),
        changedByUser: false,
      });
    }
    if (primary) {
      const covered = workingDays(from, to, ctx.holidays).filter((d) => !ctx.isAway(primary.id, d)).length;
      const part = days.length ? covered / days.length : 1;
      spread.set(primary.id, round((spread.get(primary.id) ?? 0) + part * (0.5 + 2 * t.share)));
    }
  }

  // Fallback: work that matches no topic goes to whoever is closest to the person's work overall.
  const scope = { projects: new Set<string>(), spaces: new Set<string>() };
  for (const t of topics) {
    const [a] = topicParts(t.ref);
    const k = topicKind(t.ref);
    if (k === 'component' || k === 'project' || k === 'approvals') scope.projects.add(a);
    if (k === 'space') scope.spaces.add(a);
  }
  // Prefer someone in for the whole absence, so the catch-all never becomes a gap of its own.
  const fbOrder = ranked(scoreAll('other', 'their work', undefined, scope));
  const fb = fbOrder.find((s) => s.awayShare === 0) ?? fbOrder.find((s) => s.awayShare <= 0.5);

  const notes = [...bundle.health.notes];
  if (topics.length === 0) notes.push(`${subjectFirst} has no recent work on this site, so everything that arrives goes to one cover.`);
  if (pool.length === 0) notes.push(`Nobody else is in ${subjectFirst}'s pool on this site, so nothing can be covered.`);

  return {
    absenceId: opts.absenceId ?? '',
    version: opts.version ?? 1,
    topics,
    assignments,
    fallback: fb ? fb.id : null,
    computedAt: opts.computedAt ?? bundle.builtAt,
    health: { ...bundle.health, notes },
  };
}

function candidateEvidence(
  ctx: EngineContext,
  id: string,
  topic: TopicRef,
  topicName: string,
  sim: SimilarSignal,
  cow: CoworkSignal,
  flat: Set<string>,
  load: { units: number; items: { ref: ItemRef }[] },
  isLightest: boolean,
  awayDays: string[],
  subjectFirst: string,
): Evidence[] {
  const ev: Evidence[] = [];
  if (topicKind(topic) === 'approvals' && sim.count === 0) {
    // An approver on open requests who has not approved recently: the role is the reason.
    const [proj] = topicParts(topic);
    ev.push({ kind: 'role', value: 1, phrase: `is an approver on ${proj} requests`, items: [], source: 'jira' });
  }
  ev.push(similarEvidence(ctx, id, topic, topicName, sim));
  const { telling, flat: flatLines } = tellingCowork(cow, flat);
  ev.push(...telling.slice(0, 1));
  const n = load.items.length;
  const loadPhrase = n === 0 ? `nothing open before ${subjectFirst} is back` : `${plural(n, 'open item', 'open items')} before ${subjectFirst} is back`;
  ev.push({ kind: 'load', value: n, phrase: isLightest ? `lightest load: ${loadPhrase}` : loadPhrase, items: load.items.map((w) => w.ref), source: 'jira' });
  ev.push(...telling.slice(1), ...flatLines);
  if (awayDays.length) ev.push({ kind: 'availability', value: awayDays.length, phrase: awayPhrase(ctx, id, awayDays), items: [], source: 'locum' });
  return ev;
}

/** Keep with the owner when only they know the topic and nobody else has real experience in it. */
function holdEvidence(ctx: EngineContext, t: Topic, order: Scored[], helperOrder: () => Scored[]): { evidence: Evidence[]; helper?: string } | null {
  // An approval cannot wait for the approver to come back: it always needs a deputy or shows as a gap.
  if (topicKind(t.ref) === 'approvals') return null;
  // With nobody who could take it at all, it is a gap to see, not a choice to hold.
  if (order.length === 0) return null;
  const subject = ctx.subject.accountId;
  const ownerOnly = t.items.filter((ref) => [...ctx.touchedBy(ref)].every((who) => who === subject));
  const total = t.items.length;
  const score = total ? ownerOnly.length / total : 0;
  if (score < HOLD.exclusivity || total < HOLD.minItems) return null;
  if (order.some((s) => s.sim.count >= HOLD.candidateItems)) return null;
  const first = ctx.first(subject);
  const ev: Evidence[] = [
    { kind: 'exclusivity', value: ownerOnly.length, phrase:
        ownerOnly.length === total
          ? `only ${first} worked on all ${total} ${topicNoun(t.ref, total)}`
          : `only ${first} worked on ${ownerOnly.length} of ${total} ${topicNoun(t.ref, total)}`, items: [...ownerOnly].sort(byString), source: 'jira' },
  ];
  if (ctx.rampUpMedianDays !== undefined) {
    const d = Math.max(1, Math.round(ctx.rampUpMedianDays * (1 + score)));
    ev.push({ kind: 'ramp-up', value: d, phrase: `about ${plural(d, 'day', 'days')} for anyone else to catch up`, items: [], source: 'locum' });
  }
  const helper = helperOrder().find((s) => s.awayShare <= 0.5);
  if (helper) ev.push({ kind: 'similar-work', value: helper.sim.count, phrase: `${ctx.first(helper.id)} is the closest if it can't wait`, items: helper.sim.items.map((r) => r.ref), source: 'jira' });
  return { evidence: ev, helper: helper?.id };
}

function gapEvidence(ctx: EngineContext, t: Topic, scored: Scored[], from: string, to: string): Evidence {
  const days = workingDays(from, to, ctx.holidays);
  if (scored.length === 0) {
    return { kind: 'availability', value: days.length, phrase: `nobody else on the team can cover ${t.name}`, items: [], source: 'locum' };
  }
  const reasons = scored
    .slice()
    .sort((a, b) => byString(a.id, b.id))
    .map((s) => {
      if (s.standing) return `${ctx.first(s.id)} ${s.standing.detail}`;
      const out = days.filter((d) => ctx.isAway(s.id, d));
      return `${ctx.first(s.id)} ${awayPhrase(ctx, s.id, out)}`;
    })
    .slice(0, 3);
  return {
    kind: 'availability',
    value: days.length,
    phrase: `nobody can cover ${t.name} ${rangeLabel(from, to)}: ${reasons.join(', ')}`,
    items: [],
    source: 'locum',
  };
}

function byRank(a: Scored, b: Scored): number {
  const ta = a.sim.count > 0 ? 0 : 1;
  const tb = b.sim.count > 0 ? 0 : 1;
  return ta - tb || b.score - a.score || byString(a.id, b.id);
}

function runnersUp(scored: Scored[], chosen: string | null): CandidateScore[] {
  return scored
    .filter((s) => s.id !== chosen)
    .sort((a, b) => (a.candidate.excluded ? 1 : 0) - (b.candidate.excluded ? 1 : 0) || byRank(a, b))
    .map((s) => s.candidate);
}

/** Calendar segments of one cover: weekends and holidays stay with the cover of the working day before them. */
function segmentsOf(from: string, to: string, holidays: ReadonlySet<string>, coverOn: (d: string) => string | null): { from: string; to: string; cover: string | null }[] {
  const all = eachDay(from, to);
  const firstWorking = all.find((d) => isWorkingDay(d, holidays));
  let current: string | null = firstWorking ? coverOn(firstWorking) : coverOn(from);
  const out: { from: string; to: string; cover: string | null }[] = [];
  for (const d of all) {
    if (isWorkingDay(d, holidays)) current = coverOn(d);
    const last = out[out.length - 1];
    if (last && last.cover === current) last.to = d;
    else out.push({ from: d, to: d, cover: current });
  }
  return out;
}

// ---------- Reading a cover map ----------

/** A hold keeps the topic with the absent person by decision; a gap has nobody available. Both have cover null. */
export function isHold(a: CoverAssignment): boolean {
  return a.cover === null && a.evidence[0]?.kind === 'exclusivity';
}

/** The assignment of a topic on a day. */
export function coverOn(map: CoverMap, topic: TopicRef, date: string): CoverAssignment | undefined {
  const d = dayOf(date);
  return map.assignments.find((a) => a.topic === topic && a.from <= d && d <= a.to);
}

export interface Route {
  topic: TopicRef;
  topicName: string;
  cover: string | null;
  held: boolean; // waits for the absent person by decision
  gap: boolean; // nobody available
  assignment?: CoverAssignment;
  helper: string | null; // for a hold or a gap: who can help if it can't wait
  text: string;
}

/** Where an arriving item goes on a day: the live router's one call. */
export function routeItem(map: CoverMap, item: Topical & { approval?: boolean }, date: string): Route {
  const topic = resolveTopic(item, map.topics);
  const topicName = map.topics.find((t) => t.ref === topic)?.name ?? 'Everything else';
  const a = topic === 'other' ? undefined : coverOn(map, topic, date);
  if (!a) {
    return { topic, topicName, cover: map.fallback, held: false, gap: map.fallback === null, helper: null, text: map.fallback ? 'covers the rest of the work' : '' };
  }
  const held = isHold(a);
  const helper = a.cover === null ? (a.runnersUp.find((c) => !c.excluded)?.accountId ?? map.fallback) : null;
  return { topic, topicName, cover: a.cover, held, gap: a.cover === null && !held, assignment: a, helper, text: a.text };
}

/**
 * Apply a person's choices to a cover map (Mark out's picker). The picked person's reasons come from the stored
 * runners-up, so the window can show «Why Cassi» without another computation. Returns a new map; version unchanged.
 */
export function decideCover(map: CoverMap, changes: { topic: TopicRef; cover: string | null; from?: string; to?: string }[]): CoverMap {
  let assignments = map.assignments.map((a) => ({ ...a }));
  for (const ch of changes) {
    const mine = assignments.filter((a) => a.topic === ch.topic);
    if (mine.length === 0) continue;
    const start = ch.from ?? mine.reduce((m, a) => (a.from < m ? a.from : m), mine[0].from);
    const end = ch.to ?? mine.reduce((m, a) => (a.to > m ? a.to : m), mine[0].to);
    const pool = new Map<string, CandidateScore>();
    for (const a of mine) for (const c of a.runnersUp) if (!pool.has(c.accountId)) pool.set(c.accountId, c);
    const picked = ch.cover ? pool.get(ch.cover) : undefined;
    const fromAssignment = ch.cover ? mine.find((a) => a.cover === ch.cover) : undefined;
    const evidence = picked?.evidence ?? fromAssignment?.evidence ?? [];
    const allScores = new Map<string, CandidateScore>(pool);
    for (const a of mine) if (a.cover && !allScores.has(a.cover)) allScores.set(a.cover, scoreFromAssignment(a));
    const others = [...allScores.values()].filter((c) => c.accountId !== ch.cover);
    const userSeg: CoverAssignment = {
      topic: ch.topic,
      topicName: mine[0].topicName,
      cover: ch.cover,
      from: start,
      to: end,
      evidence,
      text: reasonText(evidence),
      runnersUp: others.sort((a, b) => (a.excluded ? 1 : 0) - (b.excluded ? 1 : 0) || b.score - a.score || byString(a.accountId, b.accountId)),
      changedByUser: true,
    };
    const kept: CoverAssignment[] = [];
    for (const a of mine) {
      if (a.to < start || a.from > end) kept.push(a);
      else {
        if (a.from < start) kept.push({ ...a, to: dayBefore(start) });
        if (a.to > end) kept.push({ ...a, from: dayAfter(end) });
      }
    }
    const merged = [...kept, userSeg].sort((a, b) => byString(a.from, b.from));
    const joined: CoverAssignment[] = [];
    for (const a of merged) {
      const last = joined[joined.length - 1];
      if (last && last.cover === a.cover && dayAfter(last.to) === a.from && last.changedByUser === a.changedByUser) last.to = a.to;
      else joined.push({ ...a });
    }
    assignments = [...assignments.filter((a) => a.topic !== ch.topic), ...joined];
  }
  const order = new Map(map.topics.map((t, i) => [t.ref, i] as const));
  assignments.sort((a, b) => (order.get(a.topic) ?? 99) - (order.get(b.topic) ?? 99) || byString(a.from, b.from));
  return { ...map, assignments };
}

function scoreFromAssignment(a: CoverAssignment): CandidateScore {
  return { accountId: a.cover!, score: 0, similar: 0, cowork: 0, loadAfter: 0, evidence: a.evidence };
}

const dayAfter = (d: string) => addDays(d, 1);
const dayBefore = (d: string) => addDays(d, -1);
