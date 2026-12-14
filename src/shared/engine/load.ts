// How loaded a person is, by the due dates of their open work.

import type { ItemRef, WeekLoad, WorkItem } from '../types';
import { daysBetween, endOfWorkWeek } from './dates';
import { round, type EngineContext } from './context';

/** weight(due): overdue or today 1.0; d days ahead 1 / (1 + d/2) (tomorrow 0.67, in a week 0.22); no due date 0.15. */
export function weight(due: string | undefined, today: string): number {
  if (!due) return 0.15;
  const d = daysBetween(today, due);
  if (d <= 0) return 1;
  return round(1 / (1 + d / 2), 4);
}

/** Load units read as a 0..1 pressure: 3 units (about three items due now) is already heavy. */
export function pressure(units: number): number {
  return units <= 0 ? 0 : round(units / (units + 3), 4);
}

export function weekLoad(accountId: string, items: WorkItem[], today: string): WeekLoad {
  const friday = endOfWorkWeek(today);
  const rows = items.map((w) => ({ ref: w.ref, due: w.due, weight: weight(w.due, today), fromThisPlan: false }));
  return {
    accountId,
    weighted: round(rows.reduce((s, r) => s + r.weight, 0), 4),
    dueThisWeek: items.filter((w) => w.due !== undefined && w.due <= friday).length,
    items: rows,
  };
}

/** Baseline loads of everyone in the pool except the subject, before any handoff. */
export function baselineLoads(ctx: EngineContext): Record<string, WeekLoad> {
  const out: Record<string, WeekLoad> = {};
  for (const p of ctx.people) {
    if (p.accountId === ctx.subject.accountId) continue;
    out[p.accountId] = weekLoad(p.accountId, ctx.openOf(p.accountId), ctx.today);
  }
  return out;
}

/** Adds handed-off items to a baseline (a new object; the baseline is not touched). */
export function withItems(
  base: WeekLoad,
  add: { ref: ItemRef; due?: string }[],
  today: string,
): WeekLoad {
  const friday = endOfWorkWeek(today);
  const extra = add.map((a) => ({ ref: a.ref, due: a.due, weight: weight(a.due, today), fromThisPlan: true }));
  return {
    accountId: base.accountId,
    weighted: round(base.weighted + extra.reduce((s, r) => s + r.weight, 0), 4),
    dueThisWeek: base.dueThisWeek + add.filter((a) => a.due !== undefined && a.due <= friday).length,
    items: [...base.items, ...extra],
  };
}

/** Load during an absence: open items due by its last day (or without a due date), weighted from its first day. */
export function loadDuring(ctx: EngineContext, accountId: string, from: string, to: string): { units: number; items: WorkItem[]; dueBy: number } {
  const ref = from > ctx.today ? from : ctx.today;
  const items = ctx.openOf(accountId).filter((w) => !w.due || w.due <= to);
  return {
    units: round(items.reduce((s, w) => s + weight(w.due, ref), 0), 4),
    items,
    dueBy: items.filter((w) => w.due !== undefined).length,
  };
}
