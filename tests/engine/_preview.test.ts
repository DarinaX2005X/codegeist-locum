import { it } from 'vitest';
import { buildCoverMap, proposeHandoff, gapsAhead, groupGaps, rebalance } from '../../src/shared/engine';
import { seedBundle, nameOf, TODAY } from './fixtures';

it('preview', () => {
  for (const teams of ['flat', 'varied'] as const) {
    const bundle = seedBundle({ teams });
    const map = buildCoverMap(bundle, { absenceId: 'abs-alana' });
    console.log(`\n=== teams: ${teams}`);
    console.log('topics', map.topics.map((t) => `${t.name} ${t.share} (${t.items.length})`).join(' | '));
    for (const a of map.assignments) {
      console.log(`${a.topicName.padEnd(18)} ${a.from}..${a.to} → ${a.cover ? nameOf(a.cover) : 'NULL'}: ${a.text}`);
      console.log('     runners:', a.runnersUp.slice(0, 4).map((c) => `${nameOf(c.accountId)} ${c.score}${c.excluded ? ' [' + c.excluded.detail + ']' : ''}`).join('; '));
    }
    console.log('fallback', map.fallback && nameOf(map.fallback));
    const plan = proposeHandoff(bundle);
    for (const r of plan.rows) console.log(`${r.item.key} ${r.item.due ?? '-'} ${r.item.title.slice(0, 30).padEnd(30)} → ${r.proposal.to ? nameOf(r.proposal.to) : 'KEEP'}: ${r.proposal.text}`);
    const gaps = groupGaps(gapsAhead({ from: TODAY, people: bundle.people, absences: bundle.absences, coverMaps: [map] }));
    for (const g of gaps) console.log('gap', g.from, g.to, g.topicName, g.why);
    const rb = rebalance({ ...plan, createdAt: bundle.builtAt }, []);
    console.log('warnings', JSON.stringify(rb.warnings));
  }
});
