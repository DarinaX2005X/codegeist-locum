// Calendar math on 'YYYY-MM-DD' strings. Pure and time-zone free: a date is a day on the site's calendar.

const DAY_MS = 86_400_000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toUtc(date: string): number {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** The calendar day of an ISO timestamp or a date (first ten characters). */
export function dayOf(isoOrDate: string): string {
  return isoOrDate.slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return fromUtc(toUtc(date) + days * DAY_MS);
}

/** Whole days from a to b (b later → positive). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
}

export function weekdayIndex(date: string): number {
  return new Date(toUtc(date)).getUTCDay();
}

export function isWorkingDay(date: string, holidays: ReadonlySet<string> = EMPTY): boolean {
  const wd = weekdayIndex(date);
  return wd !== 0 && wd !== 6 && !holidays.has(date);
}

const EMPTY: ReadonlySet<string> = new Set();

/** Every calendar day from..to inclusive. */
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Working days (Mon–Fri, minus holidays) from..to inclusive. */
export function workingDays(from: string, to: string, holidays: ReadonlySet<string> = EMPTY): string[] {
  return eachDay(from, to).filter((d) => isWorkingDay(d, holidays));
}

/** The next `count` working days starting at `from` (included when it is a working day). */
export function nextWorkingDays(from: string, count: number, holidays: ReadonlySet<string> = EMPTY): string[] {
  const out: string[] = [];
  for (let d = from; out.length < count; d = addDays(d, 1)) if (isWorkingDay(d, holidays)) out.push(d);
  return out;
}

/** Friday of the week that contains `date` (the end of «this week»). */
export function endOfWorkWeek(date: string): string {
  const wd = weekdayIndex(date);
  const toFriday = wd === 6 ? 6 : 5 - wd; // Saturday → next Friday; Sunday → 5 days ahead
  return addDays(date, toFriday);
}

export function minDate(a: string, b: string): string {
  return a <= b ? a : b;
}

export function maxDate(a: string, b: string): string {
  return a >= b ? a : b;
}

/** «Wed 6 Jan» */
export function dayLabel(date: string): string {
  const ms = toUtc(date);
  const d = new Date(ms);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** «Mon 21 to Thu 24 Dec», «Mon 28 Dec to Wed 6 Jan», «Tue 22 Dec» for a single day. */
export function rangeLabel(from: string, to: string): string {
  if (from === to) return dayLabel(from);
  const a = new Date(toUtc(from));
  const b = new Date(toUtc(to));
  const sameMonth = a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear();
  const left = sameMonth ? `${WEEKDAYS[a.getUTCDay()]} ${a.getUTCDate()}` : dayLabel(from);
  return `${left} to ${dayLabel(to)}`;
}

/** Collapse a sorted list of days into runs of consecutive working days (weekends and holidays inside a run do not break it). */
export function runsOf(days: string[], holidays: ReadonlySet<string> = EMPTY): { from: string; to: string; days: string[] }[] {
  const out: { from: string; to: string; days: string[] }[] = [];
  for (const day of days) {
    const last = out[out.length - 1];
    if (last && workingDays(addDays(last.to, 1), addDays(day, -1), holidays).length === 0) {
      last.to = day;
      last.days.push(day);
    } else out.push({ from: day, to: day, days: [day] });
  }
  return out;
}
