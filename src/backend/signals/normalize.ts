// Pure transformers of the signals builder: Jira/Confluence/Teamwork Graph payloads in, engine shapes out.
// No I/O here, so every rule can be tested on fixtures.
import type { ActivityItem, CoWork, ItemRef, Person, SignalHealth, WorkItem } from '../../shared/types';

export const ISSUE_FIELDS = [
  'summary', 'description', 'status', 'duedate', 'priority', 'components', 'labels', 'issuetype', 'issuelinks',
  'subtasks', 'parent', 'project', 'updated', 'created', 'resolutiondate', 'assignee', 'reporter',
].join(',');

export const issueRef = (id: string | number): ItemRef => `jira:issue:${id}`;
export const pageRef = (id: string | number): ItemRef => `confluence:page:${id}`;
export const teamRef = (teamId: string): ItemRef => `manual:team:${teamId}`;

/** Plain text of an Atlassian Document Format node (or a plain string). */
export function adfToText(node: any): string {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text || '';
  if (node.type === 'mention') return node.attrs?.text || '';
  if (node.type === 'hardBreak') return ' ';
  const inner = Array.isArray(node.content) ? node.content.map(adfToText).join(node.type === 'doc' ? ' ' : '') : '';
  return inner;
}

export function excerptOf(description: unknown, max = 220): string {
  const t = adfToText(description).replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

export function categoryOf(issue: any): WorkItem['statusCategory'] {
  const key = issue?.fields?.status?.statusCategory?.key;
  return key === 'done' ? 'done' : key === 'indeterminate' ? 'indeterminate' : 'new';
}

/** Linked issues, subtasks and the parent of an issue, as ItemRefs. */
export function contextOf(issue: any): ItemRef[] {
  const f = issue?.fields || {};
  const out: ItemRef[] = [];
  for (const l of f.issuelinks || []) {
    const other = l.inwardIssue || l.outwardIssue;
    if (other?.id) out.push(issueRef(other.id));
  }
  for (const s of f.subtasks || []) if (s?.id) out.push(issueRef(s.id));
  if (f.parent?.id) out.push(issueRef(f.parent.id));
  return [...new Set(out)];
}

/** The JSM «Approvers» field (a multi-user picker); its id differs per site, so it is found by name and schema. */
export function findApproversField(fields: any[]): string | undefined {
  const hit = (fields || []).find((f) => /^approvers$/i.test(f?.name || '') && /multiuserpicker/.test(f?.schema?.custom || f?.schema?.type || ''));
  return hit?.id;
}

export const approverIds = (issue: any, fieldId?: string): string[] =>
  fieldId && Array.isArray(issue?.fields?.[fieldId]) ? issue.fields[fieldId].map((u: any) => u?.accountId).filter(Boolean).sort() : [];

export function issueToWorkItem(issue: any, baseUrl: string, approversField?: string): WorkItem {
  const f = issue.fields || {};
  const approvers = approverIds(issue, approversField);
  return {
    ...(approvers.length ? { approvers } : {}),
    ref: issueRef(issue.id),
    kind: 'issue',
    key: issue.key,
    title: f.summary || issue.key,
    excerpt: excerptOf(f.description),
    url: `${baseUrl.replace(/\/$/, '')}/browse/${issue.key}`,
    projectKey: f.project?.key,
    issueType: f.issuetype?.name,
    components: (f.components || []).map((c: any) => c.name).filter(Boolean).sort(),
    labels: [...(f.labels || [])].sort(),
    due: f.duedate || undefined,
    priority: f.priority?.name,
    status: f.status?.name,
    statusCategory: categoryOf(issue),
    owner: f.assignee?.accountId || '',
    context: contextOf(issue),
    updatedAt: toIso(f.updated),
    writable: true,
  };
}

/**
 * What the people on one issue did: the assignee (resolver when it is done), the reporter, and
 * commenters when comments were fetched. These are «last N items» activity, with no calendar window.
 */
export function issueToActivity(issue: any, opts: { comments?: boolean; approversField?: string } = {}): ActivityItem[] {
  const f = issue.fields || {};
  const ref = issueRef(issue.id);
  const base = {
    ref,
    projectKey: f.project?.key as string | undefined,
    components: (f.components || []).map((c: any) => c.name).filter(Boolean).sort() as string[],
    labels: [...(f.labels || [])].sort() as string[],
    issueType: f.issuetype?.name as string | undefined,
    linkedTo: contextOf(issue),
  };
  const out: ActivityItem[] = [];
  const done = categoryOf(issue) === 'done';
  if (f.assignee?.accountId) {
    out.push({ ...base, actor: f.assignee.accountId, role: done ? 'resolver' : 'assignee', at: toIso(f.resolutiondate || f.updated) || '' });
  }
  if (f.reporter?.accountId && f.reporter.accountId !== f.assignee?.accountId) {
    out.push({ ...base, actor: f.reporter.accountId, role: 'reporter', at: toIso(f.created || f.updated) || '' });
  }
  for (const who of approverIds(issue, opts.approversField)) {
    out.push({ ...base, actor: who, role: 'approver', at: toIso(f.updated || f.created) || '' });
  }
  if (opts.comments) {
    const seen = new Set<string>();
    for (const c of f.comment?.comments || []) {
      const who = c.author?.accountId;
      if (!who || seen.has(who) || who === f.assignee?.accountId) continue;
      seen.add(who);
      out.push({ ...base, actor: who, role: 'commenter', at: toIso(c.created) || '' });
    }
  }
  return out.filter((a) => a.at);
}

/** Jira timestamps look like 2026-03-04T10:11:12.345+0500; return a strict ISO string. */
export function toIso(value: unknown): string | undefined {
  if (!value || typeof value !== 'string') return undefined;
  const fixed = value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const t = Date.parse(fixed);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
}

/** Keeps the newest N items per actor; deterministic order (newest first, then ref). */
export function lastNPerActor(items: ActivityItem[], n: number): ActivityItem[] {
  const seen = new Set<string>();
  const unique = items.filter((a) => {
    const k = `${a.actor}|${a.ref}|${a.role}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  unique.sort((a, b) => b.at.localeCompare(a.at) || a.ref.localeCompare(b.ref) || a.actor.localeCompare(b.actor));
  const count = new Map<string, number>();
  return unique.filter((a) => {
    const c = (count.get(a.actor) || 0) + 1;
    count.set(a.actor, c);
    return c <= n;
  });
}

// ---------- Candidate pool ----------

export interface PoolInput {
  subject: string;
  teamMembers: Map<string, number>; // accountId → number of teams shared with the subject
  projectActivity: Map<string, number>; // accountId → recent issues in the subject's projects
  assignable: Record<string, string[]>;
  max: number;
}

/** Who is worth reading: shared teams first, then people active in the subject's projects, then any assignable colleague. */
export function pickPool(i: PoolInput): string[] {
  const score = new Map<string, number>();
  const bump = (id: string, by: number) => score.set(id, (score.get(id) || 0) + by);
  for (const [id, n] of i.teamMembers) bump(id, 100 + n * 10);
  for (const [id, n] of i.projectActivity) bump(id, Math.min(n, 50));
  for (const ids of Object.values(i.assignable)) for (const id of ids) if (!score.has(id)) score.set(id, 0);
  score.delete(i.subject);
  return [...score.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, i.max).map(([id]) => id);
}

export function userToPerson(u: any): Person | null {
  if (!u?.accountId) return null;
  return {
    accountId: u.accountId,
    displayName: u.displayName || u.name || 'Unknown user',
    avatarUrl: u.avatarUrls?.['48x48'],
    active: u.active !== false,
  };
}

/** Real colleagues only: active Atlassian accounts, no apps, bots or customers. */
export function isRealColleague(u: any): boolean {
  return !!u?.accountId && u.active !== false && (!u.accountType || u.accountType === 'atlassian');
}

// ---------- Co-work ----------

/** Co-work between the subject and each candidate: shared teams, co-edited pages, issues both touched. */
export function buildCoWork(i: {
  subject: string;
  candidates: string[];
  sharedTeams: Map<string, string[]>; // candidate → team ids
  pagesBy: Map<string, string[]>; // page id → account ids that contributed
  pageSource: 'teamwork-graph' | 'confluence';
  activity: ActivityItem[];
}): CoWork[] {
  const out: CoWork[] = [];
  const issuesOf = new Map<string, Set<ItemRef>>();
  for (const a of i.activity) {
    if (!a.ref.startsWith('jira:issue:')) continue;
    if (!issuesOf.has(a.actor)) issuesOf.set(a.actor, new Set());
    issuesOf.get(a.actor)!.add(a.ref);
  }
  const mine = issuesOf.get(i.subject) || new Set<ItemRef>();
  for (const b of [...i.candidates].sort()) {
    const teams = (i.sharedTeams.get(b) || []).map(teamRef).sort();
    if (teams.length) out.push({ a: i.subject, b, items: teams, source: 'teamwork-graph' });
    const pages = [...i.pagesBy.entries()].filter(([, who]) => who.includes(i.subject) && who.includes(b)).map(([id]) => pageRef(id)).sort();
    if (pages.length) out.push({ a: i.subject, b, items: pages, source: i.pageSource });
    const theirs = issuesOf.get(b) || new Set<ItemRef>();
    const both = [...mine].filter((r) => theirs.has(r)).sort();
    if (both.length) out.push({ a: i.subject, b, items: both, source: 'jira' });
  }
  return out;
}

// ---------- Teamwork Graph state and product text ----------

export type TwgCallState = 'ok' | 'empty' | 'error' | 'throttled' | 'unavailable';

/** One state for a whole set of Teamwork Graph calls, with the permission case told apart from a plain failure. */
export function foldTwgState(calls: { state: TwgCallState; error?: string }[]): SignalHealth['teamworkGraph'] {
  if (!calls.length) return 'unavailable';
  if (calls.some((c) => c.state === 'ok')) return 'ok';
  const errors = calls.filter((c) => c.state === 'error' || c.state === 'unavailable');
  if (calls.some((c) => c.state === 'throttled')) return 'throttled';
  if (errors.some((c) => /scope|permission|forbidden|not authori[sz]ed|unauthori[sz]ed|access denied|not granted|consent/i.test(c.error || ''))) return 'no-scope';
  if (errors.length) return 'unavailable';
  return 'empty';
}

/** A Teamwork Graph team as an ItemRef: the engine reads any item that is neither jira: nor confluence: as a team. */
export const teamItem = (teamAri: string): ItemRef => `manual:team:${teamAri}`;

export function twgNote(state: SignalHealth['teamworkGraph'], subjectName: string, found: { teams: number; pages: number }): string | null {
  switch (state) {
    case 'ok':
      return `Teamwork Graph answered: ${plural(found.teams, 'shared team')} and ${plural(found.pages, 'co-edited page')} count as co-work.`;
    case 'empty':
      return `Teamwork Graph has no teams or content for ${subjectName} yet (new activity appears there after about 20 minutes): reasons use Jira history only.`;
    case 'no-scope':
      return 'Teamwork Graph not granted on this site: reasons use Jira history only. A site admin can grant it when updating Locum.';
    case 'throttled':
      return 'Teamwork Graph is busy right now: reasons use Jira history only for this run.';
    default:
      return 'Teamwork Graph did not answer: reasons use Jira history only for this run.';
  }
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

// ---------- Leave requests (HR service desk «Request for Leave») ----------

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** Reads the date formats Jira puts into request field values: 2026-12-20, 20/Dec/26, 20 Dec 2026, ISO timestamps. */
export function parseDateLoose(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[\/\s-]([A-Za-z]{3})[a-z]*[\/\s-,]*\s*(\d{2}|\d{4})$/);
  if (m && MONTHS[m[2].toLowerCase()]) {
    const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return `${year}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return undefined;
}

export interface LeaveFound {
  accountId: string;
  from: string;
  to: string;
  issueId: string;
  issueKey: string;
  approved: boolean;
  note?: string;
}

/** Start and end dates from a request's field values by label, with a fallback to the two dates it holds. */
export function leaveDates(fieldValues: { fieldId?: string; label?: string; value?: unknown }[]): { from?: string; to?: string } {
  const dated = fieldValues
    .map((f) => ({ label: `${f.label || ''} ${f.fieldId || ''}`, date: parseDateLoose(f.value as string) }))
    .filter((f) => f.date) as { label: string; date: string }[];
  const start = dated.find((d) => /start|from|begin|first day|leaving/i.test(d.label));
  const end = dated.find((d) => /end|to\b|until|return|last day|back/i.test(d.label) && d !== start);
  if (start && end) return { from: start.date, to: end.date };
  if (start && !end && dated.length === 1) return { from: start.date, to: start.date };
  if (!start && !end && dated.length === 2) {
    const [a, b] = dated.map((d) => d.date).sort();
    return { from: a, to: b };
  }
  if (start) return { from: start.date, to: dated.find((d) => d !== start)?.date || start.date };
  return {};
}

export function decisionIsApproved(approvals: any[], statusName: string): boolean {
  const decided = approvals.filter((a) => a.finalDecision && a.finalDecision !== 'pending');
  if (decided.length) return decided.every((a) => a.finalDecision === 'approved');
  return /approved|granted|accepted/i.test(statusName || '');
}

export function overlaps(a: { from: string; to: string }, b: { from: string; to: string }): boolean {
  return a.from <= b.to && b.from <= a.to;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
