// Locum shared contracts. The one definition of every shape that two or more parts exchange.
// Owner: lead-tech. Builders import from here and never redefine a shape; a needed change goes to lead-tech.
// Dates are 'YYYY-MM-DD' in the site time zone, timestamps ISO strings, people are Atlassian accountIds.

// ---------- Identity of things ----------

/** One string id for every thing Locum can catch, route or hand over. Stable across plans, runs and notes. */
export type ItemRef =
  | `jira:issue:${string}` // issue id (not key: keys change on move)
  | `jira:comment:${string}:${string}` // issue id, comment id
  | `confluence:page:${string}`
  | `confluence:comment:${string}` // footer or inline comment id
  | `jira:filter:${string}`
  | `jira:dashboard:${string}`
  | `jira:project-lead:${string}` // project id
  | `jira:component-lead:${string}` // component id
  | `manual:${string}`; // checklist row the API cannot change (automation rule, plan, board admin)

export type ItemKind = 'issue' | 'page' | 'filter' | 'dashboard' | 'project-lead' | 'component-lead' | 'manual';

export interface WorkItem {
  ref: ItemRef;
  kind: ItemKind;
  key?: string; // PAY-142
  title: string; // one line
  excerpt: string; // plain text, first ~220 chars of the description
  url: string;
  projectKey?: string;
  spaceKey?: string;
  issueType?: string;
  components: string[];
  labels: string[];
  due?: string;
  priority?: string;
  status?: string;
  statusCategory?: 'new' | 'indeterminate' | 'done';
  owner: string; // current assignee / owner / lead
  approvers?: string[]; // JSM approvals waiting on these people
  context: ItemRef[]; // linked issues, subtasks, parent, linked pages
  updatedAt?: string;
  writable: boolean; // false → checklist row with a link
}

export interface Person {
  accountId: string;
  displayName: string;
  avatarUrl?: string;
  active: boolean;
  role?: string;
  roleSource?: 'manager' | 'inferred'; // roles never come from Teamwork Graph (no title field)
  away?: { from: string; to: string; absenceId: string };
}

// ---------- Topics: what a person's work is about ----------

/** A topic is how arriving work is matched to a cover. */
export type TopicRef =
  | `component:${string}:${string}` // projectKey, component name
  | `label:${string}`
  | `project:${string}`
  | `space:${string}` // Confluence space key
  | `approvals:${string}` // JSM project key: approvals waiting on the person
  | 'other'; // anything that matches no topic: goes to the fallback cover

export interface Topic {
  ref: TopicRef;
  name: string; // «Payments», «Refunds label», «HR approvals»
  share: number; // 0..1 share of the person's recent work in this topic
  items: ItemRef[]; // the recent work behind the share
}

// ---------- Evidence, reasons, scores ----------

export type EvidenceKind =
  | 'similar-work'
  | 'co-work'
  | 'linked-context'
  | 'load'
  | 'availability'
  | 'role'
  | 'exclusivity'
  | 'ramp-up'
  | 'history-proof';

export interface Evidence {
  kind: EvidenceKind;
  value: number; // the number shown, e.g. 5
  phrase: string; // «closed 5 Payments bugs»
  items: ItemRef[]; // every number opens these
  source: 'teamwork-graph' | 'jira' | 'confluence' | 'locum';
}

export type ExclusionReason = 'away' | 'role' | 'not-assignable' | 'inactive' | 'owner';

export interface CandidateScore {
  accountId: string;
  score: number; // 0..1, comparable only inside one computation
  similar: number;
  cowork: number;
  loadAfter: number; // components of the score, 0..1
  evidence: Evidence[]; // strongest first
  excluded?: { why: ExclusionReason; detail: string };
}

export interface Exclusivity {
  score: number; // share of context items only the owner touched, 0..1
  ownerOnly: number;
  total: number;
  items: ItemRef[];
  rampUpDays?: number; // from this site's own handovers; omitted when there is no history
}

export interface WeekLoad {
  accountId: string;
  weighted: number; // Σ weight(due) over open assigned items + items proposed in this plan
  dueThisWeek: number;
  items: { ref: ItemRef; due?: string; weight: number; fromThisPlan: boolean }[];
}

export interface SignalHealth {
  teamworkGraph: 'ok' | 'empty' | 'no-scope' | 'throttled' | 'unavailable';
  confluence: 'ok' | 'not-connected' | 'no-permission';
  historyItems: number; // activity items read (the seed can be a year old, so counts, not days)
  candidates: number;
  notes: string[]; // readable lines for the UI footer
}

// ---------- The engine's input ----------

export type ActivityRole = 'assignee' | 'resolver' | 'reporter' | 'commenter' | 'creator' | 'contributor' | 'owner' | 'approver';

/** One thing a person did. The engine reads «the person's last N items», not a fixed calendar window. */
export interface ActivityItem {
  ref: ItemRef;
  actor: string;
  role: ActivityRole;
  at: string;
  projectKey?: string;
  spaceKey?: string;
  components: string[];
  labels: string[];
  issueType?: string;
  linkedTo: ItemRef[];
}

export interface CoWork {
  a: string;
  b: string;
  items: ItemRef[];
  source: 'teamwork-graph' | 'jira' | 'confluence';
}

export interface SignalBundle {
  builtAt: string;
  site: { cloudId: string; timeZone: string; baseUrl: string };
  subject: string; // the person going out
  period: { from: string; to: string };
  people: Person[]; // the candidate pool incl. the subject
  openWork: WorkItem[]; // open assigned work of everyone in the pool (subject's included)
  activity: ActivityItem[]; // last N items per person
  absences: Absence[]; // every known absence overlapping the next four weeks
  assignable: Record<string, string[]>; // projectKey → accountIds that can be assigned there
  coWork: CoWork[];
  health: SignalHealth;
}

// ---------- Absence, cover map, policy ----------

export type AbsenceKind = 'leave' | 'sick' | 'conference' | 'parental' | 'overload' | 'exit' | 'other';

export interface CoverAssignment {
  topic: TopicRef;
  topicName: string;
  cover: string | null; // null = a gap: nobody available
  from: string; // a cover can hold part of the absence (split by dates)
  to: string;
  evidence: Evidence[];
  text: string; // reasonText(evidence)
  runnersUp: CandidateScore[]; // incl. excluded, with why they lost
  changedByUser: boolean;
}

export interface CoverMap {
  absenceId: string;
  version: number; // +1 on every saved change; expected-version check on write
  topics: Topic[];
  assignments: CoverAssignment[];
  fallback: string | null; // cover for work that matches no topic
  computedAt: string;
  health: SignalHealth;
}

export type PolicyMode = 'reply-and-pass' | 'reply-only';

export interface CoverPolicy {
  mode: PolicyMode;
  /** What «pass it on» means per item kind; ignored in reply-only. */
  pass: {
    assignment: 'assign' | 'watch'; // a new assignment to the absent person
    mention: 'watch' | 'none'; // an @mention of the absent person
    approval: 'add-approver' | 'none'; // a JSM approval waiting on the absent person
  };
  replyOncePerThread: true;
}

export interface Absence {
  id: string; // 'abs_' + uuid
  accountId: string;
  from: string;
  to: string;
  kind: AbsenceKind;
  note?: string;
  status: 'planned' | 'active' | 'ended' | 'cancelled';
  policy: CoverPolicy;
  coverMapVersion?: number; // the accepted cover map (stored under the absence id)
  source: 'locum' | 'jsm-request';
  sourceRef?: ItemRef; // the HR «Request for Leave» it came from, when imported
  planIds: string[];
  createdBy: string;
  createdAt: string;
}

// ---------- Absences from the HR desk (JSM «Request for Leave») ----------
//
// An approved leave request on the site's HR service desk becomes a planned Absence with
// source 'jsm-request' and sourceRef = the request, so nobody marks the same leave twice.
// Demo sites carry the HR desk with request type «Request for Leave» (issue type «[System] Service
// request with approvals»), but its form has no date fields, so the dates come from, in order:
//   1. the fields chosen in LeaveSourceConfig (an admin picks them once on the board),
//   2. the first pair found by name on the issue: Planned start/end, Target start/end, Start/End date,
//      Leave start/end, First/Last day,
//   3. dates written in the summary or description («23 Dec – 6 Jan», ISO dates),
//   4. none: the request shows on the board as «needs dates» with a link, and nothing is routed for it.
// Decision: the JSM approval's finalDecision; approved → planned/active absence; pending → shown as
// tentative on the board, never routed; declined or cancelled → the linked absence is cancelled.
// Kept current by avi:jira:updated:issue/created:issue on the desk (approval or date change) and by the
// daily schedule; re-import is idempotent by sourceRef.

export interface LeaveSourceConfig {
  deskKey: string; // e.g. HR
  requestTypeIds: string[]; // matched by name (leave, vacation, holiday, time off, PTO, absence) or chosen by an admin
  startField: string | null; // custom field id, e.g. customfield_10022 (ids differ per site)
  endField: string | null;
  chosenBy: 'auto' | 'admin';
}

export interface LeaveRequest {
  ref: ItemRef; // jira:issue:<id>
  key: string; // HR-29
  url: string;
  requester: string; // accountId of the person going on leave (reporter, or «raise on behalf of» target)
  requestTypeName: string;
  from?: string;
  to?: string;
  dateSource: 'config' | 'field-by-name' | 'text' | 'missing';
  decision: 'approved' | 'pending' | 'declined' | 'cancelled';
  absenceId?: string; // the Absence it produced
}

// ---------- Live cover ----------

export type CoverTrigger =
  | 'assigned'
  | 'mentioned-issue' // description
  | 'mentioned-comment'
  | 'confluence-page-mention'
  | 'confluence-comment-mention'
  | 'confluence-task'
  | 'approval';

export interface CoverAction {
  kind: 'reply' | 'assign' | 'watch' | 'add-approver';
  status: 'ok' | 'failed' | 'skipped';
  detail?: string; // readable: «thread already answered», «no permission to assign in PAY»
  before?: string | string[] | null; // for undo
  after?: string | string[] | null;
  replyRef?: ItemRef; // the posted reply, for undo
}

export interface CoverEvent {
  id: string; // derived event key: eventType:entityId:commentId:timestamp (Forge sends no event id)
  absenceId: string;
  absent: string;
  eventAt: string; // the event's own timestamp
  receivedAt: string;
  latencyMs: number;
  trigger: CoverTrigger;
  source: {
    ref: ItemRef;
    threadRef: ItemRef; // issue or page: the unit of «one reply per thread»
    url: string;
    title: string;
    actor?: string;
    excerpt?: string;
  };
  topic: TopicRef;
  cover: string | null;
  actions: CoverAction[];
  result: 'routed' | 'replied' | 'skipped' | 'failed' | 'undone';
  error?: string;
  undo?: { at: string; by: string; result: 'ok' | 'failed'; detail?: string };
}

// ---------- Before you go: hand off ----------

export interface PlanRow {
  rowId: ItemRef; // = item.ref
  item: WorkItem;
  topic: TopicRef;
  proposal: { to: string | null; evidence: Evidence[]; text: string }; // null = keep with owner
  candidates: CandidateScore[];
  exclusivity: Exclusivity;
  decision: { to: string | null; selected: boolean; changedByUser: boolean };
}

export interface HandoffPlan {
  id: string; // 'plan_' + uuid
  version: number;
  absenceId: string;
  owner: string;
  period: { from: string; to: string };
  createdBy: string;
  createdAt: string;
  computedMs: number;
  health: SignalHealth;
  rows: PlanRow[]; // stored in chunks of ≤ 50
  loads: Record<string, WeekLoad>; // baseline before this plan; rebalance() adds the plan's rows
  status: 'draft' | 'applying' | 'applied' | 'partial' | 'cancelled';
}

export type TransferOp =
  | 'assign'
  | 'page-owner'
  | 'filter-owner'
  | 'dashboard-owner'
  | 'project-lead'
  | 'component-lead'
  | 'note-only'
  | 'manual';

export type TransferStatus = 'queued' | 'writing' | 'verifying' | 'verified' | 'mismatch' | 'failed' | 'manual';

export interface Transfer {
  id: string; // `tr_${planId}_v${version}_${hash(rowId)}`: the idempotency key
  runId: string;
  planId: string;
  rowId: ItemRef;
  op: TransferOp;
  from: string;
  to: string;
  status: TransferStatus;
  attempts: number;
  readBack?: { field: string; expected: string; actual: string | null };
  error?: { code: 'permission' | 'not-found' | 'rate-limit' | 'conflict' | 'server' | 'unknown'; message: string; retryable: boolean };
  noteCommentId?: string;
  verifiedAt?: string;
}

export interface TransferRun {
  id: string; // `run_${planId}_v${version}`, written once
  planId: string;
  planVersion: number;
  startedBy: string;
  startedAt: string;
  finishedAt?: string;
  counts: Record<TransferStatus, number>;
}

/** Issue property `locum.handoff`: the receiver's panel and JQL read it. */
export interface HandoffNote {
  planId?: string;
  runId?: string;
  coverEventId?: string; // set when the item was routed live
  from: string;
  to: string;
  until: string;
  reasonText: string;
  evidence: Evidence[];
  context: { ref: ItemRef; title: string; url: string }[];
  lastDecisiveComment?: { author: string; at: string; excerpt: string; url: string };
  openQuestions: string[];
  handedAt: string;
  returnedAt?: string;
}

// ---------- While you were out ----------

export interface ReturnRow {
  ref: ItemRef;
  item: WorkItem;
  via: 'live' | 'hand-off';
  coverEventId?: string;
  coveredBy: string;
  whileAway: { statusFrom?: string; statusTo?: string; comments: number; actors: string[]; resolved: boolean };
  proposal: 'give-back' | 'keep-with-cover' | 'done';
  decision: { selected: boolean };
}

export interface ReturnPad {
  id: string;
  absenceId: string;
  rows: ReturnRow[];
  coverEvents: CoverEvent[];
  version: number;
}

// ---------- Proof on history ----------

export interface BacktestResult {
  projectKeys: string[];
  computedAt: string;
  calls: number;
  ms: number;
  evaluated: number;
  coldStart: number;
  candidates: number;
  withHandover: number;
  hitAt1: number; // shares 0..1
  hitAt3: number;
  baselines: { busiest: { hitAt1: number; hitAt3: number }; leastLoaded: { hitAt1: number; hitAt3: number } };
  rampUpMedianDays?: number;
  examples: { ref: ItemRef; finisher: string; locumRank: number; evidence: Evidence[] }[];
  signalsUsed: ('similar-work' | 'load')[]; // Teamwork Graph is excluded: it cannot be sliced in time
  sample: boolean; // true when computed on the sample team: labelled as sample
}

// ---------- Sample team ----------

export interface SampleRegistry {
  sampleId: string;
  createdBy: string;
  createdAt: string;
  mode: 'seeded-impersonated' | 'seeded-app-authored' | 'invited';
  projectKey: string;
  spaceKey?: string;
  deskKey?: string; // JSM project for approvals
  people: { accountId: string; role: string; persona: string }[]; // real accounts on the site only
  counts: { issues: number; resolved: number; pages: number; worklogs: number; approvals: number };
  scenarioAbsenceId?: string;
  status: 'creating' | 'ready' | 'removing' | 'removed' | 'failed';
  progress: number; // 0..1
  error?: string;
}

// ---------- Envelope and resolver map ----------

export type ErrorCode =
  | 'invalid-input'
  | 'not-found'
  | 'permission'
  | 'conflict'
  | 'rate-limit'
  | 'timeout'
  | 'not-configured'
  | 'server';

export interface LocumError {
  code: ErrorCode;
  message: string; // readable product text
  retryable: boolean;
  ref: string; // id to find the log line
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: LocumError };

export interface SiteHealth extends SignalHealth {
  rovoEnabled?: boolean; // filled by the UI via rovo.isEnabled()
  confluenceConnected: boolean;
  missingGrants: string[];
}

/** Resolver functions: name → [payload, data]. The UI calls them through bridge/api.ts only. */
export interface ResolverMap {
  'site.health': [Record<string, never>, SiteHealth];
  'people.list': [{ query?: string; projectKey?: string }, Person[]];
  'directory.setRole': [{ accountId: string; role: string }, Person];
  'board.get': [{ from: string; weeks: number }, { people: Person[]; absences: Absence[]; gaps: { date: string; topic: TopicRef; absent: string; why: string }[] }];
  'absence.save': [Omit<Absence, 'id' | 'createdAt' | 'createdBy' | 'planIds' | 'status'> & { id?: string }, Absence];
  'absence.cancel': [{ absenceId: string }, Absence];
  'absence.importLeaveRequests': [{ deskKey?: string }, Absence[]];
  'leave.config.get': [Record<string, never>, LeaveSourceConfig | null];
  'leave.config.set': [LeaveSourceConfig, LeaveSourceConfig];
  'leave.requests': [{ from: string; to: string }, LeaveRequest[]];
  'cover.compute': [{ absenceId: string }, CoverMap];
  'cover.get': [{ absenceId: string }, CoverMap];
  'cover.decide': [{ absenceId: string; version: number; changes: { topic: TopicRef; cover: string | null; from?: string; to?: string }[] }, { version: number }];
  'cover.events': [{ absenceId?: string; since?: string }, CoverEvent[]];
  'cover.undo': [{ eventId: string }, CoverEvent];
  'plan.compute': [{ absenceId: string; scope: ItemKind[] }, HandoffPlan];
  'plan.get': [{ planId: string }, HandoffPlan];
  'plan.decide': [{ planId: string; version: number; changes: { rowId: ItemRef; to: string | null; selected: boolean }[] }, { version: number }];
  'transfer.apply': [{ planId: string; version: number }, TransferRun];
  'transfer.status': [{ runId: string }, { run: TransferRun; transfers: Transfer[] }];
  'transfer.retry': [{ runId: string; rowIds: ItemRef[] }, TransferRun];
  'return.compute': [{ absenceId: string }, ReturnPad];
  'return.apply': [{ absenceId: string; version: number }, TransferRun];
  'backtest.run': [{ projectKeys: string[] }, BacktestResult];
  'backtest.get': [{ projectKeys: string[] }, BacktestResult | null];
  'audit.list': [{ from: string; to: string }, CoverEvent[]];
  'audit.csv': [{ from: string; to: string }, string];
  'sample.create': [Record<string, never>, SampleRegistry];
  'sample.status': [Record<string, never>, SampleRegistry | null];
  'sample.remove': [Record<string, never>, SampleRegistry];
}

export type ResolverName = keyof ResolverMap;
export type ResolverPayload<N extends ResolverName> = ResolverMap[N][0];
export type ResolverData<N extends ResolverName> = ResolverMap[N][1];

/** Rovo agent and MCP actions: one implementation each (src/backend/actions/). */
export type ActionKey =
  | 'who-covers'
  | 'team-availability'
  | 'mark-out'
  | 'route-item'
  | 'propose-hand-off'
  | 'apply-hand-off'
  | 'return-brief';

/** Kept here so the UI, the reply and the agent label things the same way. */
export const ROUTES = ['board', 'mark-out', 'switchboard', 'before-you-go', 'return', 'proof', 'sample', 'ask', 'kit'] as const;
export type RouteName = (typeof ROUTES)[number];
