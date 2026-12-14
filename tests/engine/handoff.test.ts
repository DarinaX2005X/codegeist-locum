import { describe, expect, it } from 'vitest';
import { proposeHandoff, rebalance, rankForItem, weight, KEEP } from '../../src/shared/engine';
import { ID, seedBundle, TODAY } from './fixtures';

const keyOf = (plan: ReturnType<typeof proposeHandoff>, title: string) => plan.rows.find((r) => r.item.title.startsWith(title))!;

describe('per-task proposals for the Hand off window', () => {
  const bundle = seedBundle();
  const plan = proposeHandoff(bundle);

  it('lists the open work in due-date order, undated last', () => {
    const dues = plan.rows.map((r) => r.item.due ?? '9999');
    expect(dues).toEqual([...dues].sort());
    expect(plan.rows).toHaveLength(8);
    expect(plan.rows[plan.rows.length - 1].item.due).toBeUndefined();
  });

  it('proposes who knows the work, spreads it over at least three people, never to someone away or unassignable', () => {
    const receivers = new Set(plan.rows.map((r) => r.proposal.to).filter(Boolean));
    expect(receivers.size).toBeGreaterThanOrEqual(3);
    for (const r of plan.rows) {
      if (!r.proposal.to) continue;
      expect([ID.max, ID.kevin, ID.alana]).not.toContain(r.proposal.to);
      expect(r.candidates.find((c) => c.accountId === r.proposal.to)?.excluded).toBeUndefined();
      expect(r.proposal.evidence.length).toBeGreaterThan(0);
      expect(r.proposal.evidence[0].items.length).toBeGreaterThan(0);
    }
    expect(keyOf(plan, 'Give the auditors').proposal.to).toBe(ID.ada);
    expect(keyOf(plan, 'Replace the battery').proposal.text).toMatch(/^worked on 15 Laptops issues of Mitch's last 30, closed 9 · worked on 6 issues with Alana · \d due this week, 1 handed over in this plan$/);
  });

  it('keeps with the owner what only the owner has touched', () => {
    const badge = keyOf(plan, 'Badge reader');
    expect(badge.proposal.to).toBeNull();
    expect(badge.decision).toEqual({ to: null, selected: false, changedByUser: false });
    expect(badge.exclusivity.score).toBeGreaterThanOrEqual(KEEP.exclusivity);
    expect(badge.proposal.text).toBe('only Alana worked on it and the 3 items linked to it');
  });

  it('adds ramp-up days when the site has handover history', () => {
    const withRamp = proposeHandoff(bundle, { rampUpMedianDays: 2 });
    expect(keyOf(withRamp, 'Badge reader').proposal.text).toContain('about 4 days for anyone else to catch up');
  });

  it('excludes someone who is out on the due date, with the dates', () => {
    const b = seedBundle();
    b.absences.push({ ...b.absences[0], id: 'abs-ada', accountId: ID.ada, from: '2026-12-16', to: '2026-12-18', kind: 'sick' });
    const p = proposeHandoff(b);
    const row = keyOf(p, 'Give the auditors');
    expect(row.proposal.to).not.toBe(ID.ada);
    expect(row.candidates.find((c) => c.accountId === ID.ada)?.excluded).toEqual({ why: 'away', detail: 'off sick Wed 16 to Thu 17 Dec' });
  });

  it('works with no due dates: every row still has a receiver and a readable week', () => {
    const p = proposeHandoff(seedBundle({ noDueDates: true }));
    const moved = p.rows.filter((r) => r.proposal.to);
    expect(moved.length).toBeGreaterThanOrEqual(6);
    expect(moved.every((r) => /nothing due this week/.test(r.proposal.text) || r.proposal.evidence.some((e) => e.kind === 'load'))).toBe(true);
  });

  it('a team of one: nothing can move, each row says why', () => {
    const p = proposeHandoff(seedBundle({ people: ['alana'] }));
    for (const r of p.rows) {
      expect(r.proposal.to).toBeNull();
      expect(r.decision.selected).toBe(false);
      expect(r.proposal.text).toBe('nobody else on the team can take it');
    }
  });

  it('is deterministic', () => {
    expect(proposeHandoff(seedBundle())).toEqual(plan);
  });
});

describe('rebalance', () => {
  const bundle = seedBundle();
  const plan = { ...proposeHandoff(bundle), createdAt: bundle.builtAt };

  it('with no changes, projects the proposed rows onto the receivers\' weeks', () => {
    const rb = rebalance(plan);
    const mitchRows = plan.rows.filter((r) => r.decision.to === ID.mitch);
    const added = mitchRows.reduce((s, r) => s + weight(r.item.due, TODAY), 0);
    expect(rb.loads[ID.mitch].weighted).toBeCloseTo(plan.loads[ID.mitch].weighted + added, 3);
    expect(rb.loads[ID.mitch].items.filter((i) => i.fromThisPlan)).toHaveLength(mitchRows.length);
  });

  it('changing one receiver moves exactly that row\'s weight from one week to the other', () => {
    const row = plan.rows.find((r) => r.decision.to === ID.mitch)!;
    const before = rebalance(plan);
    const after = rebalance(plan, [{ rowId: row.rowId, to: ID.cassi, selected: true }]);
    const w = weight(row.item.due, TODAY);
    expect(after.loads[ID.cassi].weighted).toBeCloseTo(before.loads[ID.cassi].weighted + w, 3);
    expect(after.loads[ID.mitch].weighted).toBeCloseTo(before.loads[ID.mitch].weighted - w, 3);
    const pick = after.picks[row.rowId];
    expect(pick).toMatchObject({ to: ID.cassi, byUser: true });
    expect(pick.text).toContain('handed over in this plan');
    expect(after.rows.find((r) => r.rowId === row.rowId)!.decision.changedByUser).toBe(true);
    expect(after.rows.find((r) => r.rowId === row.rowId)!.proposal.to).toBe(ID.mitch); // Locum's pick stays visible
  });

  it('unticking a row takes it off the receiver\'s week', () => {
    const row = plan.rows.find((r) => r.decision.to === ID.ada)!;
    const after = rebalance(plan, [{ rowId: row.rowId, to: ID.ada, selected: false }]);
    expect(after.loads[ID.ada].items.some((i) => i.ref === row.rowId)).toBe(false);
  });

  it('warns when the pick is away or the week gets heavy', () => {
    const row = plan.rows[0];
    const away = rebalance(plan, [{ rowId: row.rowId, to: ID.max, selected: true }]);
    expect(away.warnings).toContainEqual(expect.objectContaining({ rowId: row.rowId, kind: 'excluded' }));
    const all = plan.rows.map((r) => ({ rowId: r.rowId, to: ID.emma, selected: true }));
    const heavy = rebalance(plan, all);
    expect(heavy.warnings).toContainEqual(expect.objectContaining({ accountId: ID.emma, kind: 'heavy' }));
  });

  it('putting a row back with the owner shows the keep reason only for Locum\'s own keep', () => {
    const row = plan.rows.find((r) => r.decision.to)!;
    const after = rebalance(plan, [{ rowId: row.rowId, to: null, selected: false }]);
    expect(after.picks[row.rowId]).toEqual({ to: null, byUser: true, evidence: [], text: '' });
  });
});

describe('rankForItem', () => {
  it('ranks for one item, and as of a past moment uses only what was known then', () => {
    const bundle = seedBundle({ teams: 'none' });
    const item = bundle.openWork.find((w) => w.title.startsWith('Give the auditors'))!;
    expect(rankForItem(bundle, item)[0].accountId).toBe(ID.ada);
    // Before Ada's Access work (her newest items are late Nov 2025), Mitch had the Access history.
    const early = rankForItem(bundle, item, { asOf: '2025-11-01T00:00:00.000Z' });
    expect(early[0].accountId).not.toBe(ID.ada);
  });
});
