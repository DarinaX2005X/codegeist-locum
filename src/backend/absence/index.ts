// Personal cover setup. Dates are inclusive UTC days, the same clock as Forge triggers.
// A saved absence is a draft until cover.decide commits an accepted map version.
import type { Absence, CoverMap, Person, ResolverPayload } from '../../shared/types';
import { buildCoverMap, decideCover, gapsAhead } from '../../shared/engine';
import { defineJob, defineResolver, getResolver, enc, jiraApi, keys, kvs, LocumFailure, mapLimit, newId, type CallContext } from '../platform';
import { buildSignals } from '../signals';
import { isRealColleague, overlaps, userToPerson } from '../signals/normalize';
import { usersByIds } from '../signals/sources';
import { current, dateOk, encodeMap, ownAbsence, ownRecords, readMap, signedIn, today, updating, writeRecord } from './store';

function invalid(message: string): never { throw new LocumFailure('invalid-input', message); }
function conflict(): never { throw new LocumFailure('conflict', 'Your cover has changed. Refresh your desk to see the current choices.', true); }
function editable(a: Absence) {
  if (a.status === 'cancelled' || a.status === 'ended') throw new LocumFailure('conflict', 'This absence has ended.');
}
async function directory(input: ResolverPayload<'people.list'>, ctx: CallContext): Promise<Person[]> {
  const account = signedIn(ctx);
  const { query = '', projectKey } = input ?? {};
  if (typeof query !== 'string' || query.length > 100 || (projectKey !== undefined && (typeof projectKey !== 'string' || !/^[A-Z][A-Z0-9_]{0,39}$/i.test(projectKey)))) invalid('Check the person or project name.');
  const address = projectKey
    ? '/rest/api/3/user/assignable/search?project=' + enc(projectKey) + '&query=' + enc(query)
    : query ? '/rest/api/3/user/search?query=' + enc(query) : '/rest/api/3/users/search?startAt=0';
  const [me, others] = await Promise.all([
    jiraApi.get(ctx.actor, '/rest/api/3/myself'),
    jiraApi.raw(ctx.actor, address + '&maxResults=1000'),
  ]);
  if (me?.accountId !== account) throw new LocumFailure('permission', 'Open Locum with your own Jira account.');
  const people = new Map<string, Person>();
  for (const row of [me, ...(others.ok && Array.isArray(others.body) ? others.body : [])]) {
    if (!isRealColleague(row)) continue;
    const person = userToPerson(row);
    if (person) people.set(person.accountId, person);
  }
  return [...people.values()];
}
defineResolver('people.list', directory);

defineResolver('board.get', async (p, ctx) => {
  if (!dateOk(p?.from) || !Number.isInteger(p.weeks) || p.weeks < 1 || p.weeks > 12) invalid('Choose a start date and 1–12 weeks.');
  const [people, absences] = await Promise.all([directory({}, ctx), ownRecords(ctx)]);
  const live = absences.filter(a => a.coverMapVersion && ['planned', 'active'].includes(a.status));
  const maps = await mapLimit(live, 5, a => readMap(a.id));
  const coverMaps = maps.filter((m): m is CoverMap => !!m);
  const gaps = gapsAhead({ from: p.from, weeks: p.weeks, people, absences: live, coverMaps });
  const me = people[0];
  const away = live.find(a => a.status === 'active');
  if (me && away) me.away = { absenceId: away.id, from: away.from, to: away.to };
  return { people, absences, gaps };
});

defineResolver('absence.save', async (p, ctx) => {
  const accountId = signedIn(ctx);
  if (p?.accountId !== accountId) throw new LocumFailure('permission', 'You can only set up cover for yourself.');
  if (p.source !== 'locum' || p.sourceRef || p.coverMapVersion != null) invalid('Create a new absence to change the dates or routing policy.');
  const { from, to, policy, kind, note } = p;
  if (!dateOk(from) || !dateOk(to) || from > to || to < today() || Date.parse(to) - Date.parse(from) > 365 * 86_400_000) {
    invalid('Choose valid dates up to 366 days apart ending today or later.');
  }
  if (!['leave','sick','conference','parental','overload','exit','other'].includes(kind)) invalid('Choose a reason for being away.');
  if (note !== undefined && (typeof note !== 'string' || note.length > 500)) invalid('Use at most 500 characters for your note.');
  if (!policy?.pass || !['reply-only','reply-and-pass'].includes(policy.mode) || !['assign','watch'].includes(policy.pass.assignment)
    || !['watch','none'].includes(policy.pass.mention) || policy.pass.approval !== 'none' || policy.replyOncePerThread !== true) invalid('Use one reply per thread and leave approval rights unchanged.');
  return updating(ctx, async () => {
    const rows = await ownRecords(ctx);
    const previous = p.id !== undefined ? await ownAbsence(p.id, ctx) : undefined;
    if (previous && (previous.coverMapVersion || previous.status !== 'planned')) conflict();
    const draft: Absence = {
      id: newId('abs'), accountId, from, to, kind, ...(note ? { note } : {}), source: 'locum',
      policy: { mode: policy.mode, pass: { assignment: policy.pass.assignment, mention: policy.pass.mention, approval: 'none' }, replyOncePerThread: true },
      status: 'planned', planIds: [], createdBy: accountId, createdAt: new Date().toISOString(),
    };
    const existing = rows.find(a => a.from === from && a.to === to && a.kind === kind && a.note === draft.note &&
      a.status === 'planned' && !a.coverMapVersion && JSON.stringify(a.policy) === JSON.stringify(draft.policy));
    if (existing) return existing;
    if (rows.some(a => a.coverMapVersion && a.status !== 'cancelled' && overlaps(a, draft))) {
      throw new LocumFailure('conflict', 'You already have cover for these days. Stop it before starting another absence.');
    }
    // New dates invalidate every choice made against the old window. Revoke that draft
    // and its proposals in the same transaction so a stale tab cannot activate them.
    await writeRecord(ctx, draft, rows, undefined, previous);
    return draft;
  });
});

defineResolver('absence.cancel', async (p, ctx) => updating(ctx, async () => {
  const a = await ownAbsence(p?.absenceId, ctx);
  if (a.status !== 'cancelled' && a.status !== 'ended') {
    a.status = 'cancelled';
    await writeRecord(ctx, a, await ownRecords(ctx));
  }
  return a;
}));

async function getMap(id: string) {
  const map = await readMap(id);
  if (!map) throw new LocumFailure('not-found', 'Calculate your cover choices first.');
  return map;
}

defineResolver('cover.get', async (p, ctx) => getMap((await ownAbsence(p?.absenceId, ctx)).id));

defineResolver('cover.compute', async (p, ctx) => {
  const a = await ownAbsence(p?.absenceId, ctx);
  editable(a);
  // Reopening a confirmed absence must never replace or deactivate the live choices.
  if (a.coverMapVersion) return getMap(a.id);
  const bundle = await buildSignals({
    subject: a.accountId, actor: ctx.actor, cloudId: ctx.cloudId, period: { from: a.from, to: a.to }, today: today(),
  });
  const proposed = { ...buildCoverMap(bundle, { absenceId: a.id }), people: bundle.people };
  return updating(ctx, async () => {
    const latest = await ownAbsence(a.id, ctx);
    editable(latest);
    if (latest.coverMapVersion) return getMap(a.id);
    const previous = await readMap(a.id);
    proposed.version = (previous?.version ?? 0) + 1;
    await kvs.set(keys.coverMap(a.id), encodeMap(proposed));
    return proposed;
  });
});

function applyChoices(a: Absence, map: CoverMap, p: ResolverPayload<'cover.decide'>) {
  if (map.version !== p.version) conflict();
  const { changes } = p;
  if (!Array.isArray(changes) || changes.length > 500) invalid('Check your cover choices.');
  let fallback = map.fallback;
  for (const c of changes) {
    if (!c || typeof c.topic !== 'string' || (c.cover !== null &&
      (typeof c.cover !== 'string' || !c.cover || c.cover === a.accountId || c.cover.length > 128))) invalid('Choose a colleague or leave this topic open.');
    const from = c.from ?? a.from;
    const to = c.to ?? a.to;
    if (!dateOk(from) || !dateOk(to) || from < a.from || to > a.to || from > to) invalid('Keep each choice within your absence.');
    if (c.topic === 'other') {
      if (from !== a.from || to !== a.to) invalid('Choose the fallback for the whole absence.');
      fallback = c.cover;
      continue;
    }
    const segments = map.assignments.filter(r => r.topic === c.topic && overlaps(r, {from, to}));
    if (!segments.length || (c.cover && segments.some(r => r.cover !== c.cover && !r.runnersUp.some(candidate => candidate.accountId === c.cover && !candidate.excluded)))) {
      invalid('Choose an eligible colleague from the list for this topic.');
    }
  }
  const next = decideCover(map, changes.filter(c => c.topic !== 'other'));
  return { ...next, version: map.version + 1, fallback };
}

defineResolver('cover.decide', async (p, ctx) => {
  const a = await ownAbsence(p?.absenceId, ctx);
  editable(a);
  const map = await getMap(a.id);
  const next = applyChoices(a, map, p);
  const ids = [...new Set([...next.assignments.map(r => r.cover), next.fallback].filter((v): v is string => !!v))];
  if (ids.length) {
    const active = new Set((await usersByIds(ctx.actor, ids)).filter(isRealColleague).map(u => u.accountId));
    if (ids.some(id => !active.has(id) || id === a.accountId)) invalid('A selected colleague is no longer available in Jira. Choose someone else.');
  }
  return updating(ctx, async () => {
    const latest = await ownAbsence(a.id, ctx);
    editable(latest);
    if ((await getMap(a.id)).version !== p.version) conflict();
    const rows = await ownRecords(ctx);
    if (rows.some(r => r.id !== a.id && r.coverMapVersion && r.status !== 'cancelled' && overlaps(r, a))) conflict();
    await writeRecord(ctx, current({ ...latest, coverMapVersion: next.version }), rows, next);
    return { version: next.version };
  });
});

defineResolver('site.health', async (_, ctx) => {
  const subject = signedIn(ctx);
  const { health } = await buildSignals({ subject, actor: ctx.actor, cloudId: ctx.cloudId, period: { from: today(), to: today() } });
  return { ...health, confluenceConnected: health.confluence === 'ok', missingGrants: [
    ...(health.teamworkGraph === 'no-scope' ? ['Teamwork Graph'] : []),
    ...(health.confluence === 'no-permission' ? ['Confluence'] : []),
  ] };
});


// Read-only development smoke check. Only the invocation's allowlisted identity is used.
// No new absence, background rule or test Jira activity is created.
defineJob('check:desk', async (body, context) => {
  const b = body as { query: Record<string, string[]>; out: { value?: unknown } };
  const accountId = b.query?.as?.[0];
  if (!accountId || accountId === 'app') invalid('Run this check as an allowlisted person.');
  const ctx = { accountId, actor: accountId, cloudId: String(context?.installContext || '').split('/').pop() || '' };
  const from = today();
  const start = Date.now();
  const [board, bundle] = await Promise.all([
    getResolver('board.get')!({ from, weeks: 4 }, ctx),
    buildSignals({ subject: accountId, actor: accountId, cloudId: ctx.cloudId, period: { from, to: from }, today: from }),
  ]);
  if (board.people[0]?.accountId !== accountId || board.absences.some(a => a.accountId !== accountId)) {
    throw new Error('The desk returned the wrong identity.');
  }
  const map = buildCoverMap(bundle);
  const known = new Set([...board.people, ...bundle.people].filter(p => p.displayName).map(p => p.accountId));
  const candidates = new Set([...map.assignments.flatMap(a => [a.cover, ...a.runnersUp.map(r => r.accountId)]), map.fallback].filter(Boolean));
  b.out.value = {
    selfFirst: true, directory: known.size, ownAbsences: board.absences.length,
    candidates: candidates.size, missingNames: [...candidates].filter(c => !known.has(c!)).length,
    topics: map.topics.length, withCover: map.assignments.filter(a => a.cover).length,
    fallback: !!map.fallback, history: bundle.health.historyItems, teamworkGraph: bundle.health.teamworkGraph,
    confluence: bundle.health.confluence, ms: Date.now() - start,
  };
});
