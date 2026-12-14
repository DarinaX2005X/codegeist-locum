// Gaps over the coming weeks, for the board: on each working day, which topics and approvals of people who are out
// have nobody available, and why. Pure: absences and the accepted cover maps in, gap days out.

import type { Absence, AbsenceKind, CoverMap, Person, TopicRef } from '../types';
import { byString, firstName } from './context';
import { nextWorkingDays, runsOf } from './dates';
import { isHold } from './cover';
import { outPhrase } from './reasons';
import { topicKind } from './topics';

export interface GapDay {
  date: string;
  absent: string;
  absenceId: string;
  topic: TopicRef;
  topicName: string;
  kind: 'topic' | 'approval' | 'no-map';
  cover: string | null; // the chosen cover when they are the one missing
  why: string;
}

export interface GapRange extends Omit<GapDay, 'date'> {
  from: string;
  to: string;
  days: string[];
}

export interface GapInput {
  from: string; // usually today
  weeks?: number; // working weeks to look ahead, default 4
  people: Person[];
  absences: Absence[];
  coverMaps: CoverMap[] | Record<string, CoverMap>;
  holidays?: string[];
}

const LIVE: Absence['status'][] = ['planned', 'active'];

export function gapsAhead(input: GapInput): GapDay[] {
  const holidays = new Set(input.holidays ?? []);
  const days = nextWorkingDays(input.from, 5 * (input.weeks ?? 4), holidays);
  const maps = Array.isArray(input.coverMaps) ? new Map(input.coverMaps.map((m) => [m.absenceId, m] as const)) : new Map(Object.entries(input.coverMaps));
  const names = new Map(input.people.map((p) => [p.accountId, p] as const));
  const first = (id: string) => firstName(names.get(id)?.displayName ?? 'Someone');
  const live = input.absences.filter((a) => LIVE.includes(a.status)).sort((a, b) => byString(a.from, b.from) || byString(a.id, b.id));
  const outOn = (id: string, d: string): AbsenceKind | undefined => {
    const own = live.find((a) => a.accountId === id && a.from <= d && d <= a.to);
    if (own) return own.kind;
    const p = names.get(id);
    return p?.away && p.away.from <= d && d <= p.away.to ? 'other' : undefined;
  };

  const out: GapDay[] = [];
  for (const d of days) {
    for (const abs of live) {
      if (d < abs.from || d > abs.to) continue;
      const map = maps.get(abs.id);
      const base = { date: d, absent: abs.accountId, absenceId: abs.id };
      if (!map) {
        out.push({ ...base, topic: 'other', topicName: 'Everything', kind: 'no-map', cover: null, why: `nobody covers ${first(abs.accountId)} yet: no cover map chosen` });
        continue;
      }
      for (const t of map.topics) {
        const kind = topicKind(t.ref) === 'approvals' ? 'approval' : 'topic';
        const a = map.assignments.find((x) => x.topic === t.ref && x.from <= d && d <= x.to);
        if (!a) {
          out.push({ ...base, topic: t.ref, topicName: t.name, kind, cover: null, why: `no cover chosen for ${t.name} on this day` });
          continue;
        }
        if (isHold(a)) continue; // waiting for the person by decision is not a gap
        if (a.cover === null) {
          out.push({ ...base, topic: t.ref, topicName: t.name, kind, cover: null, why: `nobody is available for ${t.name}` });
          continue;
        }
        const missing = coverMissing(a.cover, d, names, outOn);
        if (missing) out.push({ ...base, topic: t.ref, topicName: t.name, kind, cover: a.cover, why: `${first(a.cover)} covers ${t.name} but ${missing}` });
      }
      if (map.fallback) {
        const missing = coverMissing(map.fallback, d, names, outOn);
        if (missing) out.push({ ...base, topic: 'other', topicName: 'Everything else', kind: 'topic', cover: map.fallback, why: `${first(map.fallback)} covers the rest but ${missing}` });
      } else if (map.topics.length === 0) {
        out.push({ ...base, topic: 'other', topicName: 'Everything', kind: 'topic', cover: null, why: `nobody is available to cover ${first(abs.accountId)}` });
      }
    }
  }
  return out.sort((a, b) => byString(a.date, b.date) || byString(a.absent, b.absent) || byString(a.topic, b.topic));
}

function coverMissing(id: string, d: string, people: Map<string, Person>, outOn: (id: string, d: string) => AbsenceKind | undefined): string | null {
  const p = people.get(id);
  if (p && !p.active) return 'the account is deactivated';
  const kind = outOn(id, d);
  return kind ? `is ${outPhrase(kind)}` : null;
}

/** Gap days joined into ranges per absence, topic and reason: «Laptops: Mon 21 to Thu 24 Dec, Mitch is at a conference». */
export function groupGaps(gaps: GapDay[], holidays: string[] = []): GapRange[] {
  const groups = new Map<string, GapDay[]>();
  for (const g of gaps) {
    const key = `${g.absenceId}|${g.topic}|${g.why}`;
    const list = groups.get(key) ?? [];
    list.push(g);
    groups.set(key, list);
  }
  const out: GapRange[] = [];
  for (const list of groups.values()) {
    const sample = list[0];
    const days = [...new Set(list.map((g) => g.date))].sort(byString);
    for (const run of runsOf(days, new Set(holidays))) {
      const { date: _date, ...rest } = sample;
      out.push({ ...rest, from: run.from, to: run.to, days: run.days });
    }
  }
  return out.sort((a, b) => byString(a.from, b.from) || byString(a.absent, b.absent) || byString(a.topic, b.topic));
}
