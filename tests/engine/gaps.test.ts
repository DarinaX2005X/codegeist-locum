import { describe, expect, it } from 'vitest';
import { buildCoverMap, decideCover, gapsAhead, groupGaps, nextWorkingDays, dayLabel, rangeLabel, weight } from '../../src/shared/engine';
import { absence, ID, PERIOD, seedBundle, TODAY } from './fixtures';

describe('gaps over the coming four working weeks', () => {
  const bundle = seedBundle();
  const map = buildCoverMap(bundle, { absenceId: 'abs-alana' });
  const people = bundle.people;

  it('a map that already covers the cover\'s own absence has no gaps for that topic', () => {
    const gaps = gapsAhead({ from: TODAY, people, absences: [bundle.absences[0], bundle.absences[1]], coverMaps: [map] });
    expect(gaps.filter((g) => g.absenceId === 'abs-alana')).toEqual([]);
  });

  it('a cover who goes away after the map was accepted opens a gap for those days, with the reason', () => {
    const later = absence('abs-ada-sick', ID.ada, '2026-12-29', '2026-12-31', 'sick');
    const gaps = gapsAhead({ from: TODAY, people, absences: [bundle.absences[0], later], coverMaps: [map] });
    const access = groupGaps(gaps).filter((g) => g.topic === 'component:ITS:Access');
    expect(access).toHaveLength(1);
    expect(access[0]).toMatchObject({ from: '2026-12-29', to: '2026-12-31', absent: ID.alana, cover: ID.ada, kind: 'topic' });
    expect(access[0].why).toBe('Ada covers Access but is off sick');
    expect(access[0].days).toEqual(['2026-12-29', '2026-12-30', '2026-12-31']);
  });

  it('flags approvals separately', () => {
    const later = absence('abs-jen', ID.jennifer, '2027-01-04', '2027-01-08', 'leave');
    const gaps = gapsAhead({ from: TODAY, people, absences: [bundle.absences[0], later], coverMaps: [map] });
    const hr = groupGaps(gaps).find((g) => g.topic === 'approvals:HR')!;
    expect(hr).toMatchObject({ kind: 'approval', from: '2027-01-04', to: '2027-01-06', why: 'Jennifer covers HR approvals but is on vacation' });
  });

  it('an absence with no cover map is a gap on every working day it lasts inside the window', () => {
    const gaps = gapsAhead({ from: TODAY, people, absences: [absence('abs-cassi', ID.cassi, '2026-12-21', '2026-12-25', 'conference')], coverMaps: [] });
    expect(gaps.map((g) => g.date)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25']);
    expect(gaps[0]).toMatchObject({ kind: 'no-map', topic: 'other', why: 'nobody covers Cassi yet: no cover map chosen' });
    expect(groupGaps(gaps)).toHaveLength(1);
  });

  it('a hold is a decision, not a gap; a topic with nobody available is a gap', () => {
    const held = gapsAhead({ from: TODAY, people, absences: [bundle.absences[0]], coverMaps: [map] });
    expect(held.some((g) => g.topic === 'component:FAC:Badge readers')).toBe(false);
    const lonely = buildCoverMap(seedBundle({ people: ['alana'] }), { absenceId: 'abs-alana' });
    const gaps = gapsAhead({ from: TODAY, people, absences: [bundle.absences[0]], coverMaps: { 'abs-alana': lonely } });
    const laptops = groupGaps(gaps).find((g) => g.topic === 'component:ITS:Laptops')!;
    expect(laptops).toMatchObject({ from: PERIOD.from, to: PERIOD.to, cover: null, why: 'nobody is available for Laptops' });
  });

  it('only working days within four weeks, skipping holidays; cancelled absences are ignored', () => {
    const holidays = ['2026-12-25', '2027-01-01'];
    const days = nextWorkingDays(TODAY, 20, new Set(holidays));
    expect(days).toHaveLength(20);
    expect(days).not.toContain('2026-12-25');
    const cancelled = { ...absence('abs-c', ID.cassi, '2026-12-14', '2027-02-01'), status: 'cancelled' as const };
    const long = absence('abs-r', ID.ryan, '2026-12-14', '2027-02-01');
    const gaps = gapsAhead({ from: TODAY, people, absences: [cancelled, long], coverMaps: [], holidays });
    expect(gaps.every((g) => g.absent === ID.ryan)).toBe(true);
    expect(gaps).toHaveLength(20);
    expect(gaps[gaps.length - 1].date).toBe(days[19]);
    expect(groupGaps(gaps, holidays)).toHaveLength(1); // holidays inside a run do not split it
  });

  it('changing one cover in the map changes the gaps', () => {
    const later = absence('abs-ada-sick', ID.ada, '2026-12-29', '2026-12-31', 'sick');
    const absences = [bundle.absences[0], later];
    const before = gapsAhead({ from: TODAY, people, absences, coverMaps: [map] });
    const fixed = decideCover(map, [{ topic: 'component:ITS:Access', cover: ID.mitch, from: '2026-12-29', to: '2026-12-31' }]);
    const after = gapsAhead({ from: TODAY, people, absences, coverMaps: [fixed] });
    expect(before.some((g) => g.topic === 'component:ITS:Access')).toBe(true);
    expect(after.some((g) => g.topic === 'component:ITS:Access')).toBe(false);
  });
});

describe('dates and load math', () => {
  it('labels days and ranges the way the screens print them', () => {
    expect(dayLabel('2027-01-06')).toBe('Wed 6 Jan');
    expect(rangeLabel('2026-12-21', '2026-12-24')).toBe('Mon 21 to Thu 24 Dec');
    expect(rangeLabel('2026-12-28', '2027-01-06')).toBe('Mon 28 Dec to Wed 6 Jan');
  });

  it('weights work by due date', () => {
    expect(weight('2026-12-10', TODAY)).toBe(1);
    expect(weight(TODAY, TODAY)).toBe(1);
    expect(weight('2026-12-15', TODAY)).toBeCloseTo(0.6667, 3);
    expect(weight('2026-12-21', TODAY)).toBeCloseTo(0.2222, 3);
    expect(weight(undefined, TODAY)).toBe(0.15);
  });
});
