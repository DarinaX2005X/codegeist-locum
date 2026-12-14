// The week: a person's working days, filled by what is due (design/kit/kit.js week, weekline, dayLabels).
// A cell is one normal full day. Grey is work they already have, red print is what is handed to them,
// and past a full day the fill rises above the cell top in wine: overload is seen, not counted.
import { useLayoutEffect, useRef } from 'react';
import type { LoadView } from './types';
import { cx, flag, vars } from './util';

/** A normal full day, in the engine's weighted units. */
export const CAPACITY = 2;
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

export interface DayParts {
  ownH: number; // % of the cell
  inH: number;
  overH: number; // % above the cell, capped at 45
  over: boolean;
  busy: boolean;
}

export function dayParts(load: LoadView, i: number, capacity = CAPACITY): DayParts {
  const own = load.own[i] ?? 0;
  const inc = load.incoming[i] ?? 0;
  const total = own + inc;
  const ownH = (Math.min(own, capacity) / capacity) * 100;
  const inH = ((Math.max(0, Math.min(total, capacity) - Math.min(own, capacity))) / capacity) * 100;
  const overH = Math.min(Math.max(0, total - capacity) / capacity, 0.45) * 100;
  return { ownH, inH, overH, over: total > capacity, busy: total >= capacity * 0.75 };
}

/** «Room every day», «Busy Tue and Wed», «Too much on Mon to Wed»: the week in words, for the line beside it and for screen readers. */
export function weekSay(load: LoadView, { days = 5, dayNames = WEEKDAYS, capacity = CAPACITY }: { days?: number; dayNames?: string[]; capacity?: number } = {}): string {
  const over: string[] = [];
  const busy: string[] = [];
  for (let i = 0; i < Math.min(days, 5); i++) {
    const d = dayParts(load, i, capacity);
    if (d.over) over.push(dayNames[i]);
    else if (d.busy) busy.push(dayNames[i]);
  }
  const list = (a: string[]) => (a.length > 2 ? `${a[0]} to ${a[a.length - 1]}` : a.join(' and '));
  if (over.length) return `Too much on ${list(over)}`;
  if (busy.length) return `Busy ${list(busy)}`;
  return 'Room every day';
}

export const isOverSay = (say: string) => say.startsWith('Too much');

export interface WeekProps {
  load: LoadView;
  /** Five cells beside a name, or ten across a whole width. */
  days?: number;
  full?: boolean;
  /** Mid size, for the crew cards above the Hand off button. */
  mid?: boolean;
  today?: number;
  offDays?: number[];
  dayNames?: string[];
  capacity?: number;
}

export function Week({ load, days, full = false, mid = false, today = 0, offDays = [], dayNames, capacity = CAPACITY }: WeekProps) {
  const n = days ?? (full ? 10 : 5);
  const cells = useRef<(HTMLSpanElement | null)[]>([]);
  const prev = useRef<number[] | null>(null);
  const parts = Array.from({ length: n }, (_, i) => dayParts(load, i, capacity));

  // A cell whose incoming part changed flashes once (700 ms). Restarted by toggling the attribute.
  useLayoutEffect(() => {
    const now = parts.map((p) => p.inH);
    const before = prev.current;
    if (before) {
      now.forEach((h, i) => {
        const el = cells.current[i];
        if (el && before[i] !== undefined && before[i] !== h) {
          el.removeAttribute('data-pulse');
          void el.offsetWidth;
          el.setAttribute('data-pulse', '');
        }
      });
    }
    prev.current = now;
  });

  return (
    <span className={cx('lc-week', full && 'lc-week--full', mid && 'lc-week--mid')} style={vars({ '--days': n })} role="img" aria-label={weekSay(load, { days: n, dayNames, capacity })}>
      {parts.map((d, i) => (
        <span key={i} ref={(el) => { cells.current[i] = el; }} className="lc-week__day" data-today={flag(i === today)} data-off={flag(offDays.includes(i))}>
          <span className="lc-week__fill lc-week__fill--own" style={{ height: `${d.ownH}%` }} />
          <span className="lc-week__fill lc-week__fill--in" style={{ bottom: `${d.ownH}%`, height: `${d.inH}%` }} />
          <span className="lc-week__fill lc-week__fill--over" style={{ bottom: '100%', height: `${d.overH}%` }} />
        </span>
      ))}
    </span>
  );
}

/** The week with its sentence under it. */
export function WeekLine(props: WeekProps) {
  const say = weekSay(props.load, { dayNames: props.dayNames, capacity: props.capacity });
  return (
    <span className="lc-weekline">
      <Week {...props} />
      <WeekSay say={say} />
    </span>
  );
}

export function WeekSay({ say }: { say: string }) {
  return (
    <span className="lc-weekline__say" data-over={flag(isOverSay(say))}>
      {say}
    </span>
  );
}

/** Day letters over a week, today in red print. */
export function DayLabels({ letters, days = 10, today = 0 }: { letters: string[]; days?: number; today?: number }) {
  return (
    <div className="lc-days" style={vars({ '--days': days })} aria-hidden="true">
      {letters.slice(0, days).map((d, i) => (
        <span key={i} data-today={flag(i === today)}>
          {d}
        </span>
      ))}
    </div>
  );
}

/** Puts a person's items on the days they are due: weight 1 on the due day, 0.5 the day before. */
export function loadFromDue(ownDue: number[], incomingDue: number[] = [], days = 10): LoadView {
  const weigh = (dues: number[]) => {
    const w = new Array(days).fill(0);
    dues.forEach((d) => {
      if (d < 0 || d >= days) return;
      w[d] += 1;
      if (d > 0) w[d - 1] += 0.5;
    });
    return w;
  };
  return { own: weigh(ownDue), incoming: weigh(incomingDue) };
}

export type { LoadView };
