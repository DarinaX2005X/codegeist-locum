// Feature entry: signals. Reads the site into a SignalBundle for the engine and the cover backend.
// Use: import { buildSignals } from '../signals'. src/backend/features.ts imports this file so the dev check step registers.
import { defineJob } from '../platform';
import { buildSignals } from './build';
import './explore';

export { buildSignals, locumAbsences, leaveToAbsence } from './build';
export type { SignalOptions } from './build';

/** Development check: builds a bundle for ?subject=<accountId> (default: the person the check acts as) and reports the numbers. */
defineJob('check:signals', async (body: any, context: any) => {
  const q = body.query || {};
  const as = q.as?.[0] || 'app';
  const subject = q.subject?.[0] || as;
  const cloudId = String(context?.installContext || '').split('/').pop() || '';
  const today = new Date().toISOString().slice(0, 10);
  const started = Date.now();
  const bundle = await buildSignals({
    subject, actor: as === 'app' ? 'app' : as, cloudId, period: { from: today, to: today },
    budgetMs: Number(q.budgetMs?.[0] || 18000),
  });
  body.out.value = {
    ms: Date.now() - started,
    people: bundle.people.map((p) => p.displayName),
    openWork: bundle.openWork.length,
    activity: bundle.activity.length,
    absences: bundle.absences.map((a) => ({ who: a.accountId, from: a.from, to: a.to, source: a.source })),
    assignable: Object.fromEntries(Object.entries(bundle.assignable).map(([k, v]) => [k, v.length])),
    coWork: bundle.coWork.map((c) => ({ b: c.b, n: c.items.length, source: c.source })),
    health: bundle.health,
  };
});
