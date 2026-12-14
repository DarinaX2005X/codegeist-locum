// An indexed, read-only view of a SignalBundle that every engine function shares.
// The engine never knows whether the data is a sample or a real site: it only reads the bundle.

import type { Absence, ActivityItem, ActivityRole, AbsenceKind, ItemRef, Person, SignalBundle, WorkItem } from '../types';
import { dayOf, eachDay } from './dates';

export interface EngineOptions {
  /** The day the computation is made for (site calendar). Default: the bundle's build day. */
  today?: string;
  /** How many of a person's most recent distinct items count as their recent work. Default 30. */
  recentItems?: number;
  /** Public holidays on the site calendar; not working days. */
  holidays?: string[];
  /** Median days to a first action after a reassignment on this site (from the proof backtest). */
  rampUpMedianDays?: number;
}

export const DEFAULT_RECENT = 30;

/** One distinct thing a person worked on, with their strongest role on it. */
export interface RecentItem {
  ref: ItemRef;
  at: string;
  role: ActivityRole;
  roles: ActivityRole[];
  rank: number; // 0 = most recent
  recency: number; // 0.5^(rank / half), 1 for the newest
  projectKey?: string;
  spaceKey?: string;
  components: string[];
  labels: string[];
  issueType?: string;
  linkedTo: ItemRef[];
  open?: boolean; // from the person's open work rather than activity
}

const ROLE_WEIGHT: Record<ActivityRole, number> = {
  resolver: 1,
  approver: 1,
  assignee: 0.9,
  owner: 0.8,
  creator: 0.8,
  contributor: 0.8,
  commenter: 0.5,
  reporter: 0.4,
};

export function roleWeight(role: ActivityRole): number {
  return ROLE_WEIGHT[role];
}

const ROLE_ORDER: ActivityRole[] = ['resolver', 'approver', 'assignee', 'owner', 'creator', 'contributor', 'commenter', 'reporter'];

function strongest(roles: ActivityRole[]): ActivityRole {
  return [...roles].sort((a, b) => ROLE_ORDER.indexOf(a) - ROLE_ORDER.indexOf(b))[0];
}

export function byString(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function round(n: number, digits = 4): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

export interface AwaySpan {
  from: string;
  to: string;
  kind: AbsenceKind | 'unknown';
  absenceId: string;
}

export interface EngineContext {
  bundle: SignalBundle;
  today: string;
  recentN: number;
  holidays: ReadonlySet<string>;
  rampUpMedianDays?: number;
  subject: Person;
  people: Person[]; // sorted by accountId
  person(id: string): Person | undefined;
  first(id: string): string;
  /** A person's last N distinct items, newest first. */
  recent(id: string): RecentItem[];
  /** Everyone who touched a ref, at any time in the bundle. */
  touchedBy(ref: ItemRef): ReadonlySet<string>;
  /** Open, not-done work assigned to a person. */
  openOf(id: string): WorkItem[];
  awaySpans(id: string): AwaySpan[];
  isAway(id: string, date: string): boolean;
  awayOn(id: string, date: string): AwaySpan | undefined;
  canAssign(id: string, projectKey?: string): boolean;
}

export function createContext(bundle: SignalBundle, opts: EngineOptions = {}): EngineContext {
  const today = opts.today ?? dayOf(bundle.builtAt);
  const recentN = Math.max(1, opts.recentItems ?? DEFAULT_RECENT);
  const half = Math.max(1, recentN / 2);
  const holidays: ReadonlySet<string> = new Set(opts.holidays ?? []);

  const people = [...bundle.people].sort((a, b) => byString(a.accountId, b.accountId));
  const byId = new Map(people.map((p) => [p.accountId, p] as const));
  const subject = byId.get(bundle.subject) ?? {
    accountId: bundle.subject,
    displayName: 'This person',
    active: true,
  };

  // Group activity by person and ref.
  const grouped = new Map<string, Map<ItemRef, ActivityItem[]>>();
  const touched = new Map<ItemRef, Set<string>>();
  for (const a of bundle.activity) {
    let refs = grouped.get(a.actor);
    if (!refs) grouped.set(a.actor, (refs = new Map()));
    const list = refs.get(a.ref);
    if (list) list.push(a);
    else refs.set(a.ref, [a]);
    let who = touched.get(a.ref);
    if (!who) touched.set(a.ref, (who = new Set()));
    who.add(a.actor);
  }

  const open = new Map<string, WorkItem[]>();
  for (const w of bundle.openWork) {
    if (w.statusCategory === 'done') continue;
    const list = open.get(w.owner);
    if (list) list.push(w);
    else open.set(w.owner, [w]);
    let who = touched.get(w.ref);
    if (!who) touched.set(w.ref, (who = new Set()));
    who.add(w.owner);
  }
  for (const list of open.values()) list.sort(compareWork);

  const recentCache = new Map<string, RecentItem[]>();
  function recent(id: string): RecentItem[] {
    const cached = recentCache.get(id);
    if (cached) return cached;
    const refs = grouped.get(id) ?? new Map<ItemRef, ActivityItem[]>();
    const items: Omit<RecentItem, 'rank' | 'recency'>[] = [];
    for (const [ref, acts] of refs) {
      const latest = [...acts].sort((a, b) => byString(b.at, a.at))[0];
      const roles = [...new Set(acts.map((a) => a.role))].sort(byString) as ActivityRole[];
      items.push({
        ref,
        at: latest.at,
        role: strongest(roles),
        roles,
        projectKey: latest.projectKey,
        spaceKey: latest.spaceKey,
        components: [...new Set(acts.flatMap((a) => a.components))].sort(byString),
        labels: [...new Set(acts.flatMap((a) => a.labels))].sort(byString),
        issueType: latest.issueType,
        linkedTo: [...new Set(acts.flatMap((a) => a.linkedTo))].sort(byString) as ItemRef[],
      });
    }
    items.sort((a, b) => byString(b.at, a.at) || byString(a.ref, b.ref));
    const out = items.slice(0, recentN).map((it, rank) => ({ ...it, rank, recency: round(0.5 ** (rank / half)) }));
    recentCache.set(id, out);
    return out;
  }

  const spans = new Map<string, AwaySpan[]>();
  const addSpan = (id: string, s: AwaySpan) => {
    const list = spans.get(id) ?? [];
    if (!list.some((x) => x.from === s.from && x.to === s.to)) list.push(s);
    spans.set(id, list);
  };
  for (const a of bundle.absences) {
    if (a.status === 'cancelled' || a.status === 'ended') continue;
    addSpan(a.accountId, { from: a.from, to: a.to, kind: a.kind, absenceId: a.id });
  }
  for (const p of people) if (p.away) addSpan(p.accountId, { ...p.away, kind: kindOf(bundle.absences, p.away.absenceId) });
  for (const list of spans.values()) list.sort((a, b) => byString(a.from, b.from) || byString(a.absenceId, b.absenceId));

  const awayOn = (id: string, date: string) => (spans.get(id) ?? []).find((s) => s.from <= date && date <= s.to);

  return {
    bundle,
    today,
    recentN,
    holidays,
    rampUpMedianDays: opts.rampUpMedianDays,
    subject,
    people,
    person: (id) => byId.get(id),
    first: (id) => firstName(byId.get(id)?.displayName ?? (id === subject.accountId ? subject.displayName : 'Someone')),
    recent,
    touchedBy: (ref) => touched.get(ref) ?? new Set(),
    openOf: (id) => open.get(id) ?? [],
    awaySpans: (id) => spans.get(id) ?? [],
    isAway: (id, date) => awayOn(id, date) !== undefined,
    awayOn,
    canAssign: (id, projectKey) => {
      if (!projectKey) return true;
      const list = bundle.assignable[projectKey];
      return list === undefined || list.includes(id);
    },
  };
}

function kindOf(absences: Absence[], id: string): AbsenceKind | 'unknown' {
  return absences.find((a) => a.id === id)?.kind ?? 'unknown';
}

export function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] || displayName;
}

/** Due date first (no due last), then key/ref, so every pass over work is in the same order. */
export function compareWork(a: WorkItem, b: WorkItem): number {
  if (a.due && b.due) return byString(a.due, b.due) || byString(a.ref, b.ref);
  if (a.due) return -1;
  if (b.due) return 1;
  return byString(a.ref, b.ref);
}

/** Days a person is away inside from..to (calendar days). */
export function awayDaysWithin(ctx: EngineContext, id: string, from: string, to: string): string[] {
  return eachDay(from, to).filter((d) => ctx.isAway(id, d));
}

const KIND_WORD: Record<AbsenceKind | 'unknown', string> = {
  leave: 'vacation',
  sick: 'sick leave',
  conference: 'conference',
  parental: 'parental leave',
  overload: 'busy',
  exit: 'leaving',
  other: 'away',
  unknown: 'away',
};

export function kindWord(kind: AbsenceKind | 'unknown'): string {
  return KIND_WORD[kind];
}
