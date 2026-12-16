// SignalBundle on the real site. Reads Jira, Confluence, Teamwork Graph, Locum absences and approved
// leave requests in parallel inside a time budget, and says in plain words which source answered.
import { kvs, listByPrefix, mapLimit, type Actor } from '../platform';
import type { Absence, ActivityItem, CoWork, ItemRef, Person, SignalBundle, SignalHealth, WorkItem } from '../../shared/types';
import { Budget } from './budget';
import {
  findApproversField, addDays, buildCoWork, foldTwgState, isRealColleague, issueToActivity, issueToWorkItem, lastNPerActor, overlaps, pickPool,
  plural, twgNote, userToPerson, type LeaveFound,
} from './normalize';
import {
  allFields, approvedLeaveRequests, assignableIn, contributedPages, myTimeZone, pageVersionAuthors, probeConfluence, quote, searchIssues, siteInfo,
  twgPageContributors, twgSubject, usersByIds, type TwgSubject,
} from './sources';

export interface SignalOptions {
  subject: string;
  period: { from: string; to: string };
  /** Who the reads act as: undefined = the signed-in user, 'app', or an accountId (offline impersonation). */
  actor?: Actor;
  cloudId: string;
  /** Total time the whole build may use. The resolver limit is 25 s; the default leaves room for the engine. */
  budgetMs?: number;
  /** Last N Jira items read per person (the seed is old, so counts, not a calendar window). */
  historyPerPerson?: number;
  /** Colleagues to read besides the subject. */
  poolMax?: number;
  /** Read these projects instead of the ones the subject works in. */
  projectKeys?: string[];
  /** Today in the site's time zone; for tests. */
  today?: string;
  /** Reuse a bundle built for this absence in the last `maxAgeMs`. */
  cache?: { absenceId: string; maxAgeMs: number };
}

const DEFAULT_POLICY: Absence['policy'] = {
  mode: 'reply-and-pass',
  pass: { assignment: 'assign', mention: 'watch', approval: 'add-approver' },
  replyOncePerThread: true,
};

function todayIn(tz: string | undefined, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

function statusFor(a: { from: string; to: string }, today: string): Absence['status'] {
  return a.to < today ? 'ended' : a.from <= today ? 'active' : 'planned';
}

/** Absences Locum stores itself, still relevant for the window. */
export async function locumAbsences(window: { from: string; to: string }): Promise<Absence[]> {
  const rows = await listByPrefix<Absence>('absence:', Number.MAX_SAFE_INTEGER);
  return rows
    .map((r) => ({ ...r.value, note: undefined, kind: 'other' as const }))
    .filter((a) => a && a.accountId && a.coverMapVersion && a.status !== 'cancelled' && a.status !== 'ended' && overlaps(a, window))
    .sort((a, b) => a.from.localeCompare(b.from) || a.id.localeCompare(b.id));
}

export function leaveToAbsence(l: LeaveFound, today: string): Absence {
  return {
    id: `abs_jsm_${l.issueId}`,
    accountId: l.accountId,
    from: l.from,
    to: l.to,
    kind: 'leave',
    note: l.note,
    status: statusFor(l, today),
    policy: DEFAULT_POLICY,
    source: 'jsm-request',
    sourceRef: `jira:issue:${l.issueId}` as ItemRef,
    planIds: [],
    createdBy: l.accountId,
    createdAt: `${l.from}T00:00:00.000Z`,
  };
}

const CACHE_KEY = (absenceId: string) => `signals:${absenceId}`;

export async function buildSignals(opts: SignalOptions): Promise<SignalBundle> {
  if (opts.cache) {
    const hit = await kvs.get<{ at: number; bundle: SignalBundle }>(CACHE_KEY(opts.cache.absenceId)).catch(() => undefined);
    if (hit && Date.now() - hit.at < opts.cache.maxAgeMs && hit.bundle.subject === opts.subject) return hit.bundle;
  }
  const b = await collect(opts);
  if (opts.cache) {
    const size = JSON.stringify(b).length;
    if (size < 200_000) await kvs.set(CACHE_KEY(opts.cache.absenceId), { at: Date.now(), bundle: b }).catch(() => undefined);
  }
  return b;
}

async function collect(opts: SignalOptions): Promise<SignalBundle> {
  const as = opts.actor;
  const budget = new Budget(opts.budgetMs ?? 18_000);
  const N = opts.historyPerPerson ?? 30;
  const poolMax = opts.poolMax ?? 12;
  const subject = opts.subject;

  // ---- Phase A: everything that needs only the subject ----
  const [site, fieldList, tz, subjectUsers] = await Promise.all([
    budget.run('The site address', () => siteInfo(as), { baseUrl: '' }),
    budget.run('The site’s Jira fields', () => allFields(as), [] as any[]),
    budget.run('The site time zone', () => myTimeZone(as), undefined),
    budget.run('The person’s Jira profile', () => usersByIds(as, [subject]), [] as any[]),
  ]);
  const today = opts.today || todayIn(tz);
  const subjectName = subjectUsers[0]?.displayName || 'this person';
  const horizon = { from: today < opts.period.from ? today : opts.period.from, to: [addDays(today, 28), opts.period.to].sort().pop()! };
  const approversField = findApproversField(fieldList);
  const fieldsFor = (more = '') => [approversField, more].filter(Boolean).join(',');
  const approverJql = approversField ? `cf[${approversField.replace('customfield_', '')}] = "${subject}"` : '';

  const [openSubject, recentSubject, reportedSubject, approvalsOpen, approvalsPast, confluence, twgS, stored, leave] = await Promise.all([
    budget.run(`Open Jira work of ${subjectName}`, () => searchIssues(as, `assignee = "${subject}" AND statusCategory != Done ORDER BY duedate ASC, updated DESC`, 100, fieldsFor('comment')), [] as any[]),
    budget.run(`Recent Jira work of ${subjectName}`, () => searchIssues(as, `assignee = "${subject}" ORDER BY updated DESC`, N, fieldsFor()), [] as any[]),
    budget.run(`Jira items reported by ${subjectName}`, () => searchIssues(as, `reporter = "${subject}" AND assignee != "${subject}" ORDER BY updated DESC`, Math.max(5, Math.floor(N / 2)), fieldsFor()), [] as any[]),
    approverJql ? budget.run(`Approvals waiting on ${subjectName}`, () => searchIssues(as, `${approverJql} AND statusCategory != Done ORDER BY updated DESC`, 50, fieldsFor()), [] as any[]) : Promise.resolve([] as any[]),
    approverJql ? budget.run(`Approvals ${subjectName} was asked for`, () => searchIssues(as, `${approverJql} ORDER BY updated DESC`, N, fieldsFor()), [] as any[]) : Promise.resolve([] as any[]),
    budget.run('Confluence', () => probeConfluence(as), 'not-connected' as SignalHealth['confluence']),
    as === 'app'
      ? Promise.resolve<TwgSubject | null>(null)
      : budget.run('Teamwork Graph', () => twgSubject(as, subject), null as TwgSubject | null, 0.5),
    budget.run('Absences marked in Locum', () => locumAbsences(horizon), [] as Absence[]),
    budget.run('Approved leave requests', () => approvedLeaveRequests(as, horizon), { found: [] as LeaveFound[], typeFound: true, skipped: 0 }),
  ]);

  // ---- Scope: only projects the subject works in, or the ones the caller opened ----
  const scopeCount = new Map<string, number>();
  for (const i of [...openSubject, ...recentSubject, ...reportedSubject]) {
    const k = i.fields?.project?.key;
    if (k) scopeCount.set(k, (scopeCount.get(k) || 0) + 1);
  }
  const projectKeys = (opts.projectKeys?.length ? opts.projectKeys : [...scopeCount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k)).slice(0, 5);

  // ---- Phase B: the candidate pool ----
  const [assignableLists, projectPages] = await Promise.all([
    mapLimit(projectKeys, 5, (k) => budget.run(`Who can be assigned in ${k}`, () => assignableIn(as, k), [] as any[], 0.5)),
    mapLimit(projectKeys, 5, (k) => budget.run(`Recent work in ${k}`, () => searchIssues(as, `project = "${k}" ORDER BY updated DESC`, 60), [] as any[], 0.5)),
  ]);
  const userCache = new Map<string, any>();
  assignableLists.flat().forEach((u) => userCache.set(u.accountId, u));
  const assignable: Record<string, string[]> = {};
  projectKeys.forEach((k, i) => {
    assignable[k] = assignableLists[i].filter(isRealColleague).map((u) => u.accountId).sort();
  });
  const projectActivity = new Map<string, number>();
  for (const issue of projectPages.flat()) {
    const a = issue.fields?.assignee?.accountId;
    if (a) projectActivity.set(a, (projectActivity.get(a) || 0) + 1);
  }
  const teamMembers = new Map<string, number>();
  const teamsOf = new Map<string, string[]>(); // member → team ids shared with the subject
  for (const t of twgS?.teams || []) {
    for (const m of t.members) {
      if (m === subject) continue;
      teamMembers.set(m, (teamMembers.get(m) || 0) + 1);
      teamsOf.set(m, [...(teamsOf.get(m) || []), t.id]);
    }
  }
  const ranked = pickPool({ subject, teamMembers, projectActivity, assignable, max: poolMax * 2 });
  const missing = ranked.filter((id) => !userCache.has(id));
  const fetched = missing.length ? await budget.run('Profiles of colleagues', () => usersByIds(as, missing), [] as any[], 0.4) : [];
  fetched.forEach((u) => userCache.set(u.accountId, u));
  const candidates = ranked.filter((id) => isRealColleague(userCache.get(id))).slice(0, poolMax);

  // ---- Phase C: each candidate's open work, last N items and pages ----
  const approvalProjects = [...new Set([...approvalsOpen, ...approvalsPast].map((i: any) => i.fields?.project?.key).filter(Boolean))].sort() as string[];
  const scopeJql = projectKeys.length ? ` AND project in (${quote(projectKeys)})` : '';
  const perPerson = await mapLimit(candidates, 6, async (id) => {
    const name = userCache.get(id)?.displayName || 'a colleague';
    const [open, recent, pages, approvals] = await Promise.all([
      projectKeys.length ? budget.run(`Open Jira work of ${name}`, () => searchIssues(as, `assignee = "${id}" AND statusCategory != Done${scopeJql} ORDER BY duedate ASC, updated DESC`, 50, fieldsFor()), [] as any[], 0.6) : [],
      projectKeys.length ? budget.run(`Recent Jira work of ${name}`, () => searchIssues(as, `assignee = "${id}"${scopeJql} ORDER BY updated DESC`, N, fieldsFor()), [] as any[], 0.6) : [],
      confluence === 'ok' ? budget.run(`Confluence pages of ${name}`, () => contributedPages(as, id, 15), { items: [] as ActivityItem[], ids: [] as string[] }, 0.6) : { items: [] as ActivityItem[], ids: [] as string[] },
      approvalProjects.length && approversField ? budget.run(`Approvals of ${name}`, () => searchIssues(as, `cf[${approversField.replace('customfield_', '')}] = "${id}" AND project in (${quote(approvalProjects)}) ORDER BY updated DESC`, Math.max(5, Math.floor(N / 2)), fieldsFor()), [] as any[], 0.6) : [],
    ]);
    return { id, open, recent, pages, approvals };
  });
  const subjectPages = confluence === 'ok' ? await budget.run(`Confluence pages of ${subjectName}`, () => contributedPages(as, subject, 15), { items: [] as ActivityItem[], ids: [] as string[] }, 0.5) : { items: [] as ActivityItem[], ids: [] as string[] };

  // ---- Page co-work: Teamwork Graph first, version authors over REST when it has nothing ----
  const pagesBy = new Map<string, string[]>();
  const twgPageCalls: { state: any; error?: string }[] = [];
  let pageSource: 'teamwork-graph' | 'confluence' = 'teamwork-graph';
  const twgPages = (twgS?.pageAris || []).slice(0, 6);
  if (twgPages.length) {
    const got = await mapLimit(twgPages, 6, (p) => budget.run('Page contributors from Teamwork Graph', () => twgPageContributors(as, p), null as Awaited<ReturnType<typeof twgPageContributors>> | null, 0.5));
    for (const g of got) if (g) { twgPageCalls.push(g.call); if (g.who.length) pagesBy.set(g.id, g.who); }
  }
  if (!pagesBy.size && confluence === 'ok' && subjectPages.ids.length) {
    pageSource = 'confluence';
    const ids = subjectPages.ids.slice(0, 6);
    const got = await mapLimit(ids, 6, (id) => budget.run('Page versions from Confluence', () => pageVersionAuthors(as, id), [] as string[], 0.5));
    ids.forEach((id, i) => { if (got[i].length) pagesBy.set(id, got[i]); });
  }

  // ---- Assemble ----
  const subjectIssues = [...openSubject, ...recentSubject, ...reportedSubject];
  const activityRaw: ActivityItem[] = [
    ...subjectIssues.flatMap((i) => issueToActivity(i, { comments: true, approversField })),
    ...[...approvalsOpen, ...approvalsPast].flatMap((i) => issueToActivity(i, { approversField })),
    ...projectPages.flat().flatMap((i) => issueToActivity(i, { approversField })),
    ...perPerson.flatMap((p) => [...p.open, ...p.recent, ...p.approvals].flatMap((i) => issueToActivity(i, { approversField }))),
    ...subjectPages.items,
    ...perPerson.flatMap((p) => p.pages.items),
  ];
  const people = new Set([subject, ...candidates]);
  const activity = lastNPerActor(activityRaw.filter((a) => people.has(a.actor)), N + 15);

  const baseUrl = site.baseUrl;
  const workById = new Map<string, WorkItem>();
  for (const i of [...openSubject, ...approvalsOpen, ...perPerson.flatMap((p) => p.open)]) {
    if (i.fields?.status?.statusCategory?.key === 'done') continue;
    workById.set(String(i.id), issueToWorkItem(i, baseUrl, approversField));
  }
  const openWork = [...workById.values()].sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.ref.localeCompare(b.ref));

  const personOf = (id: string): Person | null => userToPerson(userCache.get(id) || (id === subject ? subjectUsers[0] : undefined));
  const peopleOut = [subject, ...candidates].map(personOf).filter(Boolean) as Person[];

  const subjectActivityForCoWork = activity.filter((a) => people.has(a.actor));
  const coWork: CoWork[] = buildCoWork({ subject, candidates, sharedTeams: teamsOf, pagesBy, pageSource, activity: subjectActivityForCoWork });

  // Absences: Locum's own plus approved leave requests that Locum has not imported yet.
  const importedRefs = new Set(stored.map((a) => a.sourceRef).filter(Boolean));
  const fromLeave = leave.found.filter((l) => !importedRefs.has(`jira:issue:${l.issueId}` as ItemRef) && people.has(l.accountId)).map((l) => leaveToAbsence(l, today));
  const absences = [...stored, ...fromLeave].filter((a) => overlaps(a, horizon)).sort((a, b) => a.from.localeCompare(b.from) || a.id.localeCompare(b.id));

  // ---- Health, in product words ----
  const twgCalls = [...(twgS?.calls || []), ...twgPageCalls];
  const twgState: SignalHealth['teamworkGraph'] = twgS ? foldTwgState(twgCalls) : 'unavailable';
  const notes: string[] = [];
  const sharedTeamCount = new Set([...teamsOf.values()].flat()).size;
  const twgLine = as === 'app'
    ? 'Teamwork Graph needs a signed-in person, so this background run uses Jira history only.'
    : twgNote(twgState, subjectName, { teams: sharedTeamCount, pages: pageSource === 'teamwork-graph' ? pagesBy.size : 0 });
  if (twgLine) notes.push(twgLine);
  if (confluence === 'not-connected') notes.push('Confluence is not connected on this site: page owners and co-edited pages are not used.');
  if (confluence === 'no-permission') notes.push('Locum cannot read Confluence for this user: page signals are not used.');
  if (confluence === 'ok' && pageSource === 'confluence' && pagesBy.size) notes.push(`Co-edited pages come from Confluence page history (${plural(pagesBy.size, 'page')}).`);
  if (!projectKeys.length) notes.push(`${subjectName} has no Jira work to learn topics from yet, so there are no topics to cover.`);
  else notes.push(`Topics and workload come from ${projectKeys.join(', ')}; other projects are not read.`);
  if (leave.found.length || fromLeave.length) notes.push(`${plural(fromLeave.length, 'approved leave request')} read from the HR service desk.`);
  else if (!leave.typeFound) notes.push('No “Request for Leave” requests found on the service desks: only absences marked in Locum are used.');
  if (leave.skipped) notes.push(`${plural(leave.skipped, 'leave request')} had no readable dates and was left out.`);
  const newest = activity.filter((a) => a.actor === subject).map((a) => a.at).sort().pop();
  if (newest && Date.parse(newest) < Date.now() - 90 * 86_400_000) notes.push(`${subjectName}’s latest activity is older than 90 days, so recent work is counted by items, not by date.`);
  notes.push(...budget.notes);

  const health: SignalHealth = {
    teamworkGraph: twgState,
    confluence,
    historyItems: activity.length,
    candidates: candidates.length,
    notes,
  };

  return {
    builtAt: new Date().toISOString(),
    site: { cloudId: opts.cloudId, timeZone: tz || 'UTC', baseUrl },
    subject,
    period: opts.period,
    people: peopleOut,
    openWork,
    activity,
    absences,
    assignable,
    coWork,
    health,
  };
}
