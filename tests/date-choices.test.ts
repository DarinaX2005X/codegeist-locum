import { describe, expect, it } from 'vitest';
import { arrival, sample, today } from '../static/app/src/rehearsal';
import { mergeChoice } from '../static/app/src/decisions';
import { addDays, buildCoverMap, decideCover } from '../src/shared/engine';

describe('Editing the cover timeline', () => {
  const from = today();
  const to = addDays(from, 6);
  const map = buildCoverMap(sample(from, to));
  const topic = 'component:OPS:Payments' as const;
  const full = { topic, from, to, cover: 'luc' };

  it('preserves the rest of an existing selection when changing its first day', () => {
    const firstDay = { ...full, to: from, cover: 'maya' };
    const changed = decideCover(map, mergeChoice([full], firstDay));
    expect(arrival(changed, topic, from).cover).toBe('maya');
    expect(arrival(changed, topic, addDays(from, 1)).cover).toBe('luc');
    expect(arrival(changed, topic, to).cover).toBe('luc');
  });

  it('keeps both sides of an intentional one-day hold and replaces repeat edits', () => {
    const d = addDays(from, 2);
    const single = { ...full, from: d, to: d, cover: null };
    const changes = mergeChoice([full, { ...single, cover: 'maya' }], single);
    const changed = decideCover(map, changes);
    expect(changes).toEqual([full, single]);
    expect([from, d, to].map((date) => arrival(changed, topic, date).cover)).toEqual(['luc', null, 'luc']);
    expect(arrival(changed, 'component:OPS:Refunds', d).cover).toBe('maya');
  });

  it('keeps the fallback as a single decision over the entire period', () => {
    const fallback = { ...full, topic: 'other' as const };
    const cleared = { ...fallback, cover: null };
    expect(mergeChoice([full, fallback], cleared)).toEqual([full, cleared]);
  });
});
