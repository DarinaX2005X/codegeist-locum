// Who knows a topic or an item, who worked with the subject, who is free, who is excluded and why.

import type { CandidateScore, Evidence, ItemRef, Person, TopicRef, WorkItem } from '../types';
import { byString, roleWeight, round, type EngineContext, type RecentItem } from './context';
import { rangeLabel, runsOf, workingDays } from './dates';
import { plural, outPhrase } from './reasons';
import { itemsInTopic, topicKind, topicNoun, topicParts } from './topics';

export const WEIGHTS = { similar: 0.55, cowork: 0.25, load: 0.2, away: 0.3 } as const;

/** Everyone who could cover: the pool minus the subject, in accountId order (the tie-break). */
export function candidatesOf(ctx: EngineContext): Person[] {
  return ctx.people.filter((p) => p.accountId !== ctx.subject.accountId);
}

// ---------- Co-work ----------

export interface CoworkSignal {
  raw: number;
  evidence: Evidence[];
}

const isPage = (r: string) => r.startsWith('confluence:');
const isIssue = (r: string) => r.startsWith('jira:issue:') || r.startsWith('jira:comment:');
const issueOf = (r: ItemRef): ItemRef => (r.startsWith('jira:comment:') ? (`jira:issue:${r.split(':')[2]}` as ItemRef) : r);

/**
 * Co-work with the subject. Teamwork Graph (teams, co-edited pages, shared work) is the signal when present;
 * REST co-activity (issues and pages both touched in the bundle) is the signal otherwise, and adds at half weight
 * next to Teamwork Graph so that a graph where everyone shares every team still tells people apart.
 */
export function coworkTable(ctx: EngineContext): Map<string, CoworkSignal> {
  const subject = ctx.subject.accountId;
  const first = ctx.first(subject);
  const other = (a: string, b: string) => (a === subject ? b : b === subject ? a : null);
  const twg = new Map<string, Set<ItemRef>>();
  const rest = new Map<string, { refs: Set<ItemRef>; source: 'jira' | 'confluence' }[]>();
  for (const c of ctx.bundle.coWork) {
    const who = other(c.a, c.b);
    if (!who) continue;
    if (c.source === 'teamwork-graph') {
      const s = twg.get(who) ?? new Set<ItemRef>();
      c.items.forEach((i) => s.add(i));
      twg.set(who, s);
    } else {
      const list = rest.get(who) ?? [];
      list.push({ refs: new Set(c.items.map(issueOf)), source: c.source });
      rest.set(who, list);
    }
  }
  const twgPresent = twg.size > 0;

  // Refs the subject touched (activity at any time + open work).
  const mine = new Set<ItemRef>();
  for (const a of ctx.bundle.activity) if (a.actor === subject) mine.add(issueOf(a.ref));
  for (const w of ctx.openOf(subject)) mine.add(w.ref);

  const shared = new Map<string, Set<ItemRef>>();
  for (const a of ctx.bundle.activity) {
    if (a.actor === subject) continue;
    const r = issueOf(a.ref);
    if (!mine.has(r)) continue;
    const s = shared.get(a.actor) ?? new Set<ItemRef>();
    s.add(r);
    shared.set(a.actor, s);
  }

  const out = new Map<string, CoworkSignal>();
  for (const p of candidatesOf(ctx)) {
    const id = p.accountId;
    const g = [...(twg.get(id) ?? [])];
    const graph = new Set<ItemRef>(g);
    const teams = g.filter((r) => !isPage(r) && !isIssue(r)).sort(byString);
    const graphPages = g.filter(isPage);
    const graphIssues = g.filter(isIssue);
    const restRefs = new Set<ItemRef>(shared.get(id) ?? []);
    for (const r of rest.get(id) ?? []) r.refs.forEach((x) => restRefs.add(x));
    const restPages = [...restRefs].filter((r) => isPage(r) && !graph.has(r));
    const restIssues = [...restRefs].filter((r) => !isPage(r) && !graph.has(r));
    const factor = twgPresent ? 0.5 : 1;
    const raw = teams.length + 0.5 * (graphPages.length + graphIssues.length) + factor * 0.5 * (restPages.length + restIssues.length);

    const pages = [...graphPages, ...restPages].sort(byString);
    const issues = [...graphIssues, ...restIssues].sort(byString);
    const ev: Evidence[] = [];
    if (teams.length) ev.push({ kind: 'co-work', value: teams.length, phrase: `in ${plural(teams.length, 'team', 'teams')} with ${first}`, items: teams, source: 'teamwork-graph' });
    if (pages.length) ev.push({ kind: 'co-work', value: pages.length, phrase: `co-edited ${plural(pages.length, 'page', 'pages')} with ${first}`, items: pages, source: graphPages.length ? 'teamwork-graph' : 'confluence' });
    if (issues.length) ev.push({ kind: 'co-work', value: issues.length, phrase: `worked on ${plural(issues.length, 'issue', 'issues')} with ${first}`, items: issues, source: graphIssues.length ? 'teamwork-graph' : 'jira' });
    // The strongest line first: teams weigh a full point each, shared pages and issues half.
    ev.sort((a, b) => strength(b) - strength(a) || byString(a.phrase, b.phrase));
    out.set(id, { raw: round(raw), evidence: ev });
  }
  return out;
}

function strength(e: Evidence): number {
  return e.phrase.startsWith('in ') ? e.value : e.value * 0.5;
}

// ---------- Similar work ----------

export interface SimilarSignal {
  raw: number;
  count: number;
  closed: number;
  items: RecentItem[];
}

export function similarToTopic(ctx: EngineContext, id: string, topic: TopicRef, scope?: { projects: Set<string>; spaces: Set<string> }): SimilarSignal {
  const items = itemsInTopic(ctx.recent(id), topic, scope);
  return {
    raw: round(items.reduce((s, r) => s + r.recency * roleWeight(r.role), 0)),
    count: items.length,
    closed: items.filter((r) => r.roles.includes('resolver')).length,
    items,
  };
}

/** «closed 5 Payments issues of Ben's last 20», «approved 3 HR requests of Ada's last 30», «no Payments issues among Ben's last 30». */
export function similarEvidence(ctx: EngineContext, id: string, topic: TopicRef, topicName: string, s: SimilarSignal): Evidence {
  const n = s.count;
  const last = Math.min(ctx.recentN, ctx.recent(id).length);
  const who = ctx.first(id);
  const kind = topicKind(topic);
  const source = kind === 'space' ? 'confluence' : 'jira';
  const items = s.items.map((r) => r.ref);
  if (n === 0) {
    const what = topic === 'other' ? `${topicName.toLowerCase()}` : topicNoun(topic, 2);
    const phrase = last === 0 ? `no recent work on this site` : `no ${what} among ${who}'s last ${last}`;
    return { kind: 'similar-work', value: 0, phrase, items: [], source };
  }
  // Closing an issue says more than touching it: when they closed some, the line counts those.
  const closed = s.items.filter((r) => r.roles.includes('resolver'));
  const useClosed = kind !== 'approvals' && kind !== 'space' && closed.length > 0;
  const count = useClosed ? closed.length : n;
  let verb: string;
  if (kind === 'approvals') verb = 'approved';
  else if (kind === 'space') verb = 'edited';
  else verb = useClosed ? 'closed' : 'worked on';
  const noun = topic === 'other' ? `${count === 1 ? 'item' : 'items'} in ${topicName}` : topicNoun(topic, count);
  return {
    kind: 'similar-work',
    value: count,
    phrase: `${verb} ${count} ${noun} of ${who}'s last ${last}`,
    items: useClosed ? closed.map((r) => r.ref) : items,
    source,
  };
}

/** Co-work lines (teams / pages / issues) that have the same value for everyone say nothing about who to pick. */
export function flatCoworkLines(cowork: Map<string, CoworkSignal>): Set<string> {
  const values = new Map<string, Set<number>>();
  for (const sig of cowork.values()) {
    for (const e of sig.evidence) {
      const set = values.get(coworkLine(e)) ?? new Set<number>();
      set.add(e.value);
      values.set(coworkLine(e), set);
    }
  }
  const flat = new Set<string>();
  for (const [k, set] of values) {
    const holders = [...cowork.values()].filter((s) => s.evidence.some((e) => coworkLine(e) === k)).length;
    if (set.size === 1 && holders === cowork.size && cowork.size > 1) flat.add(k);
  }
  return flat;
}

const coworkLine = (e: Evidence) => e.phrase.replace(/\d+/, '#').replace(/ with .*/, '');

/** A person's co-work lines with the ones that tell people apart first; flat lines go last. */
export function tellingCowork(sig: CoworkSignal, flat: Set<string>): { telling: Evidence[]; flat: Evidence[] } {
  return {
    telling: sig.evidence.filter((e) => !flat.has(coworkLine(e))),
    flat: sig.evidence.filter((e) => flat.has(coworkLine(e))),
  };
}

const MAX_ITEM_POINTS = 5;

/** Similarity of someone's recent work to one item: same component 3, shared label 2, same project 1 and same type there 1 more, same space 2, linked 2. */
export function similarToItem(ctx: EngineContext, id: string, item: WorkItem, tags: ReadonlySet<string>): { raw: number; linked: RecentItem[] } {
  const context = new Set<ItemRef>(item.context);
  let raw = 0;
  const linked: RecentItem[] = [];
  for (const r of ctx.recent(id)) {
    let pts = 0;
    if (item.projectKey && r.projectKey === item.projectKey && r.components.some((c) => item.components.includes(c))) pts += 3;
    if (r.labels.some((l) => !tags.has(l) && item.labels.includes(l))) pts += 2;
    if (item.projectKey && r.projectKey === item.projectKey) pts += item.issueType && r.issueType === item.issueType ? 2 : 1;
    if (item.spaceKey && r.spaceKey === item.spaceKey) pts += 2;
    const isLinked = context.has(r.ref) || r.linkedTo.includes(item.ref) || r.linkedTo.some((x) => context.has(x));
    if (isLinked) {
      pts += 2;
      linked.push(r);
    }
    raw += Math.min(MAX_ITEM_POINTS, pts) * r.recency * roleWeight(r.role);
  }
  return { raw: round(raw), linked };
}

// ---------- Exclusions ----------

export type Exclusion = NonNullable<CandidateScore['excluded']>;

/** Ever approved in this JSM project, or is an approver on an open request there. */
export function approvesIn(ctx: EngineContext, id: string, projectKey: string): boolean {
  if (ctx.bundle.activity.some((a) => a.actor === id && a.role === 'approver' && a.projectKey === projectKey)) return true;
  return ctx.bundle.openWork.some((w) => w.projectKey === projectKey && (w.approvers ?? []).includes(id));
}

/** Exclusions that hold for the whole absence (availability is handled by dates). */
export function standingExclusion(ctx: EngineContext, p: Person, topic: TopicRef | undefined, projectKey: string | undefined): Exclusion | undefined {
  if (!p.active) return { why: 'inactive', detail: 'account is deactivated' };
  if (topic && topicKind(topic) === 'approvals') {
    const [proj] = topicParts(topic);
    if (!approvesIn(ctx, p.accountId, proj)) return { why: 'role', detail: `doesn't approve ${proj} requests` };
    return undefined;
  }
  const mine = ctx.subject.role?.trim().toLowerCase();
  const theirs = p.role?.trim().toLowerCase();
  if (mine && theirs && mine !== theirs) return { why: 'role', detail: `${p.role}, a different job` };
  if (!ctx.canAssign(p.accountId, projectKey)) return { why: 'not-assignable', detail: `can't be assigned in ${projectKey}` };
  return undefined;
}

/** The days in from..to a person is out, as readable ranges with the reason: «at a conference Mon 21 to Thu 24 Dec». */
export function awayPhrase(ctx: EngineContext, id: string, days: string[]): string {
  const runs = runsOf(days, ctx.holidays);
  return runs
    .map((r) => {
      const span = ctx.awayOn(id, r.from);
      return `${span ? outPhrase(span.kind) : 'out'} ${rangeLabel(r.from, r.to)}`;
    })
    .join(', ');
}

export function awayWorkingDays(ctx: EngineContext, id: string, from: string, to: string): string[] {
  return workingDays(from, to, ctx.holidays).filter((d) => ctx.isAway(id, d));
}

/** 0..1 inside one computation: divide by the best value, 0 when nobody has any. */
export function normaliser(values: number[]): (v: number) => number {
  const max = Math.max(0, ...values);
  return (v: number) => (max > 0 ? round(v / max) : 0);
}
