// The kit page's sample team: design/kit/data.js itself (the same file the static kit renders from),
// typed and turned into the kit's view shapes. Illustrative data; the real screens use the engine.
import '@design/kit/data.js';
import React from 'react';
import type { FactKind, FactView, HandoffRowState, LoadView, PersonView } from '../../kit';

export interface SAbsence { from: number; to: number; why: string; back: string }
export interface SPerson { id: string; name: string; short: string; role: string; hue: number; trade: string; away?: SAbsence; later?: SAbsence }
export interface STask { key: string; title: string; desc: string; type: string; area: string; trade: string; due: number; exclusive?: { only: number; of: number; ramp: number } }
export interface SFact { kind: string; text: string }
export interface STopic { id: string; label: string; kind: 'component' | 'space' | 'label' | 'approvals'; where: string; area?: string; trade: string; volume: number; exclusive?: { only: number; of: number } }
export interface SCatch { id: string; time: string; ago: string; kind: 'assigned' | 'mention' | 'approval'; label: string; where: string; item: { key: string; title: string }; from: string; topic: string; did: 'assigned' | 'watcher' | 'approver' | 'held' }
export interface SBrief { key: string; title: string; who: string; status: 'done' | 'progress' | 'untouched'; what: string; comments: number; needs?: boolean; held?: boolean; caught?: boolean }
export interface SCoverLog { time: string; kind: string; icon: string; item: { key: string; title: string }; from: string; to: string | null; facts: SFact[]; state: string; note?: string }

interface Sample {
  DAYS: string[]; DAY_LETTERS: string[]; HOLIDAYS: Record<number, string>; WEEKS: [string, number][];
  dayName(i: number): string; TODAY: number; CAPACITY: number;
  people: Record<string, SPerson>; TEAM: string[]; BOARD: string[];
  tasks: STask[]; coverLog: SCoverLog[]; briefing: SBrief[]; trackRecord: { hits: number; cases: number; months: number };
  byHand: { what: string; where: string }[]; topics: STopic[]; catches: SCatch[]; incoming: SCatch;
  spans(id: string): SAbsence[]; outOn(id: string, day: number): boolean;
  coverCandidates(t: STopic, taken?: Record<string, number>): { id: string; s: number }[];
  coverMap(): Record<string, string>; coverFacts(t: STopic, id: string): SFact[];
  gaps(map?: Record<string, string>): { topic: STopic; id: string; from: number; to: number }[];
  loadOf(id: string, keys?: string[]): LoadView; isAway(p: SPerson, day?: number): boolean;
  candidates(t: STask, keysBy?: Record<string, string[]>): { id: string; s: number }[];
  unfit(t: STask): { id: string; why: string }[]; plan(): Record<string, string>;
  facts(t: STask, pid: string, incomingThisWeek?: number, opts?: { week?: boolean }): SFact[];
}

export const S: Sample = (window as unknown as { LocumSample: Sample }).LocumSample;
export const P = S.people;
export const KEEP = 'keep';
export const CREW = ['ben', 'marco', 'chloe', 'dmitri', 'priya'];

export const pv = (id: string): PersonView => {
  const p = P[id];
  return { id: p.id, name: p.name, short: p.short, role: p.role, hue: p.hue };
};

/** «<b>5</b> Refunds issues» → React nodes; the sample marks the figure of a fact in <b>. */
export function rich(s: string): React.ReactNode {
  const parts = s.split(/<b>(.*?)<\/b>/g);
  if (parts.length === 1) return s;
  return React.createElement(React.Fragment, null, ...parts.map((x, i) => (i % 2 ? React.createElement('b', { key: i }, x) : x)));
}
export const plain = (s: string) => s.replace(/<\/?b>/g, '');
export const facts = (list: SFact[]): FactView[] => list.map((f) => ({ kind: f.kind as FactKind, text: rich(f.text) }));

export const task = (key: string) => S.tasks.find((t) => t.key === key)!;
export const topic = (id: string) => S.topics.find((t) => t.id === id)!;
export const cover = S.coverMap();
export const backOf = (p: SPerson) => (p.away || p.later)!.back;
export const span = (a: number, b: number) => (a === b ? S.dayName(a) : `${S.DAYS[a]} to ${S.dayName(b)}`);
export const dueOf = (t: STask) => ({ when: t.due === S.TODAY ? 'today' : `${S.DAYS[t.due]} Dec`, soon: t.due <= 1 });
export const anna = P.anna;

/** The Hand off plan: one source for rows, crew and button. */
export interface Plan {
  picks: Record<string, string>;
  base: Record<string, string>;
  selected: Set<string>;
  state: Record<string, HandoffRowState>;
  stateText: Record<string, string>;
}

export function newPlan(): Plan {
  return { picks: S.plan(), base: S.plan(), selected: new Set(S.tasks.map((t) => t.key)), state: {}, stateText: {} };
}
export const incomingKeys = (plan: Plan, pid: string) => S.tasks.filter((t) => plan.selected.has(t.key) && plan.picks[t.key] === pid).map((t) => t.key);
export const loadFor = (plan: Plan, pid: string) => S.loadOf(pid, incomingKeys(plan, pid));

export function rowState(plan: Plan, key: string): HandoffRowState {
  if (plan.state[key]) return plan.state[key];
  if (!plan.selected.has(key)) return 'off';
  if (plan.picks[key] === KEEP) return 'keep';
  return plan.picks[key] !== plan.base[key] ? 'changed' : 'proposed';
}
