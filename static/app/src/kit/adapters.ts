// From the shared contracts (@shared/types) to the kit's view shapes. Screens call these so that
// every screen names people, facts, days and catches the same way.
import type { CoverEvent, CoverTrigger, Evidence, Person, WeekLoad } from '@shared/types';
import type { FactKind, FactView, LoadView, PersonView } from './types';
import { loadFromDue } from './week';
import { dayLabel } from './util';
import React from 'react';

/** Jira's generated avatars (initials on a colour) are replaced by Locum's own disc; real photos stay. */
const GENERATED = /initials|default-avatar|avatar-management.*%2Finitials%2F|\/initials\//i;

export function personView(p: Person): PersonView {
  return {
    id: p.accountId,
    name: p.displayName,
    short: p.displayName.split(' ')[0],
    role: p.role,
    avatarUrl: p.avatarUrl && !GENERATED.test(p.avatarUrl) ? p.avatarUrl : undefined,
  };
}

/** People by account id, for screens that receive ids in events and plans. */
export function peopleIndex(people: Person[]): Record<string, PersonView> {
  return Object.fromEntries(people.map((p) => [p.accountId, personView(p)]));
}

const FACT_SIGN: Record<Evidence['kind'], FactKind> = {
  'similar-work': 'similar',
  'co-work': 'together',
  'linked-context': 'page',
  load: 'week',
  availability: 'out',
  role: 'approve',
  exclusivity: 'only',
  'ramp-up': 'ramp',
  'history-proof': 'check',
};

/** «closed 5 Payments bugs» with the 5 set in bold, behind the evidence's own sign. */
export function factFromEvidence(e: Evidence): FactView {
  const n = String(e.value);
  const phrase = e.phrase.charAt(0).toUpperCase() + e.phrase.slice(1);
  const at = phrase.indexOf(n);
  const text = at < 0 ? phrase : React.createElement(React.Fragment, null, phrase.slice(0, at), React.createElement('b', null, n), phrase.slice(at + n.length));
  return { kind: FACT_SIGN[e.kind] ?? 'similar', text };
}

/** The red print at the top of a catch. */
export function catchLabel(trigger: CoverTrigger): string {
  switch (trigger) {
    case 'assigned': return 'New assignment';
    case 'approval': return 'Approval request';
    case 'confluence-page-mention':
    case 'confluence-comment-mention':
    case 'confluence-task': return 'Mention in Confluence';
    default: return 'Mention in Jira';
  }
}

/** What Locum did with a catch, in the words the slip's foot uses. */
export function didText(e: CoverEvent, coverShort?: string): string {
  const ok = (k: string) => e.actions.some((a) => a.kind === k && a.status === 'ok');
  const replied = ok('reply') ? ' and replied in the thread' : '';
  if (ok('assign')) return `Assigned it to ${coverShort}${replied}`;
  if (ok('watch')) return `Added ${coverShort} as a watcher${replied}`;
  if (ok('add-approver')) return `Made ${coverShort} the approver${replied}`;
  if (e.result === 'failed') return e.error ?? 'Locum could not act on it';
  return e.cover ? `Replied in the thread` : `Kept it for them${replied}`;
}

/** Working days (Mon to Fri) from a date, as 'YYYY-MM-DD'. */
export function workDays(fromIso: string, count = 20): string[] {
  const out: string[] = [];
  const d = new Date(`${fromIso.slice(0, 10)}T00:00:00Z`);
  while (out.length < count) {
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** A person's week from the engine's load: work they have in grey, work from this plan in red print. */
export function loadView(w: WeekLoad | undefined, days: string[]): LoadView {
  const index = (due?: string) => (due ? days.indexOf(due.slice(0, 10)) : -1);
  const own = (w?.items ?? []).filter((i) => !i.fromThisPlan).map((i) => index(i.due));
  const inc = (w?.items ?? []).filter((i) => i.fromThisPlan).map((i) => index(i.due));
  return loadFromDue(own, inc, days.length);
}

/** «today» or «Wed 16 Dec», and whether it is due within a working day. */
export function dueView(due: string | undefined, days: string[]): { when: string; soon: boolean } | undefined {
  if (!due) return undefined;
  const i = days.indexOf(due.slice(0, 10));
  return { when: i === 0 ? 'today' : dayLabel(due), soon: i >= 0 && i <= 1 };
}
