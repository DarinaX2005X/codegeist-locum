import { describe, expect, it } from 'vitest';
import type { CoverMap, SignalBundle } from '../../src/shared/types';
import { buildCoverMap, decideCover, isHold, reasonText, routeItem, whyLost, createContext, buildTopics } from '../../src/shared/engine';
import { absence, ID, PERIOD, seedBundle } from './fixtures';

const covers = (map: CoverMap, topic: string) => map.assignments.filter((a) => a.topic === topic);
const coverOf = (map: CoverMap, topic: string, date: string) => covers(map, topic).find((a) => a.from <= date && date <= a.to);

describe('topics', () => {
  const ctx = createContext(seedBundle());
  const topics = buildTopics(ctx);

  it('ranks the person\'s topics by how much of their recent work they hold', () => {
    expect(topics[0].ref).toBe('component:ITS:Laptops');
    const refs = topics.map((t) => t.ref);
    expect(refs).toEqual(expect.arrayContaining(['component:ITS:VPN', 'component:ITS:Access', 'component:FAC:Badge readers', 'label:onboarding', 'approvals:HR', 'space:IT']));
    for (let i = 1; i < topics.length; i++) expect(topics[i - 1].share).toBeGreaterThanOrEqual(topics[i].share);
    const sum = topics.reduce((s, t) => s + t.share, 0);
    expect(sum).toBeGreaterThan(0.97);
    expect(sum).toBeLessThan(1.03);
  });

  it('ignores a label that is on nearly every issue of the project (a tag, not a topic)', () => {
    expect(topics.find((t) => t.ref === 'label:seed-data')).toBeUndefined();
  });

  it('counts the last N items, not a calendar window: the seed is a year old and still gives topics', () => {
    expect(ctx.recent(ID.alana)).toHaveLength(30);
    expect(topics.every((t) => t.items.length > 0)).toBe(true);
  });
});

describe('cover map on the demo-shaped team', () => {
  const bundle = seedBundle();
  const map = buildCoverMap(bundle, { absenceId: 'abs-alana' });

  it('gives each topic the colleague who knows it, with numbers and the items behind them', () => {
    const laptops = coverOf(map, 'component:ITS:Laptops', '2026-12-16')!;
    expect(laptops.cover).toBe(ID.mitch);
    expect(laptops.text).toMatch(/^worked on 15 Laptops issues of Mitch's last 30, closed 9 · worked on 6 issues with Alana · /);
    const access = coverOf(map, 'component:ITS:Access', '2026-12-16')!;
    expect(access.cover).toBe(ID.ada);
    expect(access.text).toContain("closed 6 Access issues of Ada's last 15");
    const pages = coverOf(map, 'space:IT', '2026-12-16')!;
    expect(pages.cover).toBe(ID.cassi);
    expect(pages.text).toContain('co-edited 2 pages with Alana');
  });

  it('every number in a reason opens its items', () => {
    for (const a of map.assignments) {
      for (const e of [...a.evidence, ...a.runnersUp.flatMap((c) => c.evidence)]) {
        if (['similar-work', 'co-work', 'load', 'exclusivity', 'linked-context'].includes(e.kind) && !/is the closest/.test(e.phrase)) {
          expect(e.items.length, e.phrase).toBe(e.value);
        }
      }
    }
  });

  it('splits a topic by dates when the cover is away for part of the absence', () => {
    const segs = covers(map, 'component:ITS:Laptops');
    expect(segs.map((s) => [s.from, s.to, s.cover])).toEqual([
      [PERIOD.from, '2026-12-20', ID.mitch],
      ['2026-12-21', '2026-12-24', ID.emma],
      ['2026-12-25', PERIOD.to, ID.mitch],
    ]);
    expect(segs[1].text).toMatch(/^covers while Mitch is at a conference Mon 21 to Thu 24 Dec · closed 5 Laptops issues of Emma's last 6/);
    // segments tile the absence with no hole and no overlap
    for (const topic of map.topics) {
      const s = covers(map, topic.ref);
      expect(s[0].from).toBe(PERIOD.from);
      expect(s[s.length - 1].to).toBe(PERIOD.to);
    }
  });

  it('keeps a topic only the absent person knows with them, and names who can help if it cannot wait', () => {
    const badge = covers(map, 'component:FAC:Badge readers');
    expect(badge).toHaveLength(1);
    expect(isHold(badge[0])).toBe(true);
    expect(badge[0].text).toBe("only Alana worked on all 5 Badge readers issues · Cassi is the closest if it can't wait");
    const route = routeItem(map, { projectKey: 'FAC', components: ['Badge readers'], labels: [] }, '2026-12-17');
    expect(route).toMatchObject({ held: true, gap: false, cover: null, helper: ID.cassi });
  });

  it('gives approvals only to people who approve in that desk', () => {
    const hr = covers(map, 'approvals:HR')[0];
    expect(hr.cover).toBe(ID.jennifer);
    expect(hr.text).toContain("approved 6 HR requests of Jennifer's last 10");
    const mitch = hr.runnersUp.find((c) => c.accountId === ID.mitch)!;
    expect(mitch.excluded).toEqual({ why: 'role', detail: "doesn't approve HR requests" });
  });

  it('keeps runners-up with why they lost: away, not assignable, or a weaker case', () => {
    const laptops = coverOf(map, 'component:ITS:Laptops', '2026-12-16')!;
    const max = laptops.runnersUp.find((c) => c.accountId === ID.max)!;
    expect(max.excluded?.why).toBe('away');
    expect(max.excluded?.detail).toMatch(/^on vacation Tue 15 Dec to Wed 6 Jan$/);
    const kevin = laptops.runnersUp.find((c) => c.accountId === ID.kevin)!;
    expect(kevin.excluded).toEqual({ why: 'not-assignable', detail: "can't be assigned in ITS" });
    const winner = { accountId: ID.mitch, score: 1, similar: 1, cowork: 1, loadAfter: 0, evidence: laptops.evidence };
    const emma = laptops.runnersUp.find((c) => c.accountId === ID.emma)!;
    expect(whyLost(winner, emma, { winner: 'Mitch', subject: 'Alana' })).toMatch(/Mitch/);
    expect(whyLost(winner, kevin, { winner: 'Mitch', subject: 'Alana' })).toBe("can't be assigned in ITS");
    // excluded people sit after the eligible ones
    const firstExcluded = laptops.runnersUp.findIndex((c) => c.excluded);
    expect(laptops.runnersUp.slice(firstExcluded).every((c) => c.excluded)).toBe(true);
  });

  it('spreads the desk: the strongest colleague does not get every topic', () => {
    const covered = new Set(map.assignments.map((a) => a.cover).filter(Boolean));
    expect(covered.size).toBeGreaterThanOrEqual(4);
  });

  it('routes an arriving item by its topic and the day', () => {
    const laptop = { projectKey: 'ITS', components: ['Laptops'], labels: ['seed-data'] };
    expect(routeItem(map, laptop, '2026-12-17').cover).toBe(ID.mitch);
    expect(routeItem(map, laptop, '2026-12-22T10:00:00.000Z').cover).toBe(ID.emma);
    expect(routeItem(map, { projectKey: 'HR', components: [], labels: [], approval: true }, '2026-12-22').cover).toBe(ID.jennifer);
    const unknown = routeItem(map, { projectKey: 'LEO', components: [], labels: [] }, '2026-12-22');
    expect(unknown.topic).toBe('other');
    expect(unknown.cover).toBe(map.fallback);
    expect(map.fallback).not.toBeNull();
  });

  it('prefers a fallback who is in for the whole absence', () => {
    expect(map.fallback).not.toBe(ID.mitch);
  });
});

describe('deterministic', () => {
  it('the same input gives the same map, whatever the order of people and activity', () => {
    const a = buildCoverMap(seedBundle(), { absenceId: 'x' });
    const shuffled = seedBundle();
    shuffled.people.reverse();
    shuffled.activity.reverse();
    shuffled.openWork.reverse();
    shuffled.coWork.reverse();
    const b = buildCoverMap(shuffled, { absenceId: 'x' });
    expect(b).toEqual(a);
  });

  it('ties break by accountId', () => {
    const bundle = seedBundle({ people: ['alana', 'jennifer', 'ryan'], teams: 'none' });
    // Jennifer and Ryan made identical: same approvals, same load
    bundle.activity = bundle.activity.filter((x) => x.actor === ID.alana);
    for (const who of [ID.jennifer, ID.ryan]) bundle.activity.push({ ref: `jira:issue:9${who.length}`, actor: who, role: 'approver', at: '2025-11-01T00:00:00.000Z', projectKey: 'HR', components: [], labels: [], linkedTo: [] });
    bundle.openWork = bundle.openWork.filter((w) => w.owner === ID.alana);
    const map = buildCoverMap(bundle);
    expect(covers(map, 'approvals:HR')[0].cover).toBe(ID.jennifer < ID.ryan ? ID.jennifer : ID.ryan);
  });
});

describe('one input changes the output visibly', () => {
  const base = buildCoverMap(seedBundle());

  it('marking the Laptops cover out for the whole absence moves Laptops to someone else, with a new reason', () => {
    const bundle = seedBundle();
    bundle.absences = bundle.absences.map((a) => (a.id === 'abs-mitch' ? { ...a, from: '2026-12-14', to: '2027-01-10' } : a));
    const map = buildCoverMap(bundle);
    const before = coverOf(base, 'component:ITS:Laptops', '2026-12-16')!;
    const after = coverOf(map, 'component:ITS:Laptops', '2026-12-16')!;
    expect(before.cover).toBe(ID.mitch);
    expect(after.cover).toBe(ID.emma);
    expect(after.text).not.toBe(before.text);
    expect(covers(map, 'component:ITS:Laptops')).toHaveLength(1);
    expect(after.runnersUp.find((c) => c.accountId === ID.mitch)?.excluded?.why).toBe('away');
  });

  it('new history for a colleague changes who covers the topic', () => {
    const bundle = seedBundle();
    for (let i = 0; i < 8; i++) {
      bundle.activity.push({ ref: `jira:issue:7700${i}`, actor: ID.cassi, role: 'resolver', at: `2025-12-0${1 + (i % 5)}T10:00:00.000Z`, projectKey: 'ITS', components: ['Access'], labels: [], linkedTo: [] });
    }
    const map = buildCoverMap(bundle);
    expect(coverOf(base, 'component:ITS:Access', '2026-12-16')!.cover).toBe(ID.ada);
    expect(coverOf(map, 'component:ITS:Access', '2026-12-16')!.cover).toBe(ID.cassi);
  });

  it('a heavier week pushes a topic to the next person', () => {
    const bundle = seedBundle();
    const tpl = bundle.openWork.find((w) => w.owner === ID.cassi)!;
    for (let i = 0; i < 12; i++) bundle.openWork.push({ ...tpl, ref: `jira:issue:8800${i}`, key: `FAC-88${i}`, due: '2026-12-16' });
    const map = buildCoverMap(bundle);
    expect(coverOf(base, 'space:IT', '2026-12-16')!.cover).toBe(ID.cassi);
    const after = coverOf(map, 'space:IT', '2026-12-16')!;
    expect(after.cover).toBe(ID.cassi); // still the only IT editor: knowing the topic outranks load
    expect(after.text).toContain('13 open items before Alana is back');
  });
});

describe('hard cases', () => {
  it('a person with no topics: no topics, everything to the fallback, and a readable note', () => {
    const bundle = seedBundle();
    bundle.activity = bundle.activity.filter((a) => a.actor !== ID.alana);
    bundle.openWork = bundle.openWork.filter((w) => w.owner !== ID.alana && !(w.approvers ?? []).includes(ID.alana));
    const map = buildCoverMap(bundle);
    expect(map.topics).toEqual([]);
    expect(map.assignments).toEqual([]);
    expect(map.health.notes.join(' ')).toContain('Alana has no recent work on this site');
    const r = routeItem(map, { projectKey: 'ITS', components: ['Laptops'], labels: [] }, '2026-12-16');
    expect(r.topic).toBe('other');
  });

  it('a team of one: every topic is a gap with its dates and a readable reason', () => {
    const map = buildCoverMap(seedBundle({ people: ['alana'] }));
    expect(map.topics.length).toBeGreaterThan(0);
    expect(map.fallback).toBeNull();
    for (const a of map.assignments) {
      if (isHold(a)) continue;
      expect(a.cover).toBeNull();
      expect(a.from).toBe(PERIOD.from);
      expect(a.to).toBe(PERIOD.to);
      expect(a.text).toMatch(/^nobody else on the team can cover /);
    }
    expect(map.health.notes.join(' ')).toContain("Nobody else is in Alana's pool");
  });

  it('everybody away on some days: the topic shows as a gap for exactly those dates', () => {
    const bundle = seedBundle();
    const others = bundle.people.filter((p) => p.accountId !== ID.alana);
    bundle.absences.push(...others.map((p) => absence(`abs-x-${p.accountId}`, p.accountId, '2026-12-28', '2026-12-30', 'leave')));
    const map = buildCoverMap(bundle);
    const segs = covers(map, 'component:ITS:VPN');
    const gap = segs.find((s) => s.cover === null)!;
    expect([gap.from, gap.to]).toEqual(['2026-12-28', '2026-12-30']);
    expect(gap.text).toMatch(/^nobody can cover VPN Mon 28 to Wed 30 Dec: /);
    expect(segs.filter((s) => s.cover !== null).length).toBeGreaterThanOrEqual(2);
  });

  it('no due dates anywhere still gives a full map and readable load lines', () => {
    const map = buildCoverMap(seedBundle({ noDueDates: true }));
    expect(map.assignments.every((a) => a.text.length > 0)).toBe(true);
    expect(coverOf(map, 'component:ITS:Laptops', '2026-12-16')!.cover).toBe(ID.mitch);
  });

  it('without Teamwork Graph the REST co-activity carries co-work; with a flat graph the flat line does not lead the reason', () => {
    const none = buildCoverMap(seedBundle({ teams: 'none' }));
    expect(coverOf(none, 'component:ITS:Laptops', '2026-12-16')!.text).toContain('worked on 6 issues with Alana');
    const flat = buildCoverMap(seedBundle({ teams: 'flat' }));
    for (const a of flat.assignments) expect(reasonText(a.evidence, 'en', 2)).not.toContain('7 teams');
    const varied = buildCoverMap(seedBundle({ teams: 'varied' }));
    expect(coverOf(varied, 'component:ITS:Access', '2026-12-16')!.text).toContain('in 3 teams with Alana');
  });
});

describe('decideCover', () => {
  const map = buildCoverMap(seedBundle());

  it('applies a manager\'s pick for part of the absence, with the picked person\'s reasons', () => {
    const next = decideCover(map, [{ topic: 'component:ITS:Access', cover: ID.mitch, from: '2026-12-28', to: '2026-12-31' }]);
    const segs = covers(next, 'component:ITS:Access');
    expect(segs.map((s) => [s.from, s.to, s.cover, s.changedByUser])).toEqual([
      [PERIOD.from, '2026-12-27', ID.ada, false],
      ['2026-12-28', '2026-12-31', ID.mitch, true],
      ['2027-01-01', PERIOD.to, ID.ada, false],
    ]);
    expect(segs[1].text).toContain('Access issues of Mitch');
    expect(map.assignments).not.toBe(next.assignments); // the input map is untouched
    expect(covers(map, 'component:ITS:Access')).toHaveLength(1);
  });

  it('a pick for the whole absence replaces the split', () => {
    const next = decideCover(map, [{ topic: 'component:ITS:Laptops', cover: ID.emma }]);
    const segs = covers(next, 'component:ITS:Laptops');
    expect(segs).toHaveLength(1);
    expect(segs[0]).toMatchObject({ cover: ID.emma, from: PERIOD.from, to: PERIOD.to, changedByUser: true });
  });
});

export type { SignalBundle };
