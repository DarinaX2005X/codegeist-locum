import { defineAction, defineResolver, jiraApi, LocumFailure, type CallContext } from '../platform';
import { ownRecords, readMap, signedIn, today, dateOk } from '../absence/store';
import { readReturn } from '../giveback';
import type { HandoffNote } from '../../shared/types';

// The second function argument is supplied by Forge. Never use an identity from tool inputs.
async function identity(context: Record<string, unknown>): Promise<CallContext> {
  const deny = () => new LocumFailure('permission', 'Sign in with your own Jira account to use Locum.');
  const principal = (context.principal as { accountId?: unknown } | undefined)?.accountId;
  const caller = principal ?? context.accountId;
  if ((principal !== undefined && context.accountId !== undefined && principal !== context.accountId) ||
      (caller !== undefined && (typeof caller !== 'string' || !caller.trim() || caller === 'app'))) {
    throw deny();
  }
  let actor: string | undefined;
  let me;
  try {
    me = await jiraApi.get(undefined, '/rest/api/3/myself');
  } catch (err) {
    // MCP can supply a signed Forge principal without an interactive Jira session.
    // Use only that same user, under the app's existing read scopes. Never retry a 401 or 403 response.
    if (!(err instanceof Error) || err.message !== 'Authentication Required' || !caller) throw err;
    actor = caller;
    me = await jiraApi.get(actor, '/rest/api/3/myself');
  }
  if (typeof me?.accountId !== 'string' || !me.accountId || me.accountType !== 'atlassian' || me.active === false ||
      (caller !== undefined && caller !== me.accountId)) throw deny();
  return { accountId: me.accountId, actor, cloudId: typeof context.cloudId === 'string' ? context.cloudId : '' };
}

defineAction('who-covers', async ({ topic, date }, context) => {
  const ctx = await identity(context);
  const day = date === undefined || date === '' ? today() : date;
  if (!dateOk(day)) throw new LocumFailure('invalid-input', 'Enter a date as YYYY-MM-DD.');
  if (topic !== undefined && (typeof topic !== 'string' || topic.length > 250)) {
    throw new LocumFailure('invalid-input', 'Enter a short topic name.');
  }
  const a = (await ownRecords(ctx)).find(x => x.coverMapVersion && x.status !== 'cancelled' && x.status !== 'ended' && x.from <= day && x.to >= day);
  if (!a) return { day, message: 'No confirmed cover for your account on this day.' };
  const map = await readMap(a.id);
  if (!map || map.absenceId !== a.id || map.version !== a.coverMapVersion) {
    throw new LocumFailure('conflict', 'Your cover map changed. Refresh Locum and try again.');
  }
  const name = (id: string | null) => id
    ? map.people?.find(p => p.accountId === id)?.displayName || 'Assigned colleague (see Locum)'
    : 'Held for you';
  const filter = (topic ?? '').trim().toLowerCase();
  const assignments = map.assignments.filter(x => x.from <= day && x.to >= day && x.topicName.toLowerCase().includes(filter));
  return {
    day, mode: a.policy.mode, through: a.to, otherWork: name(map.fallback),
    topics: assignments.map(x => ({
      topic: x.topicName, cover: name(x.cover), why: x.text || (x.cover ? 'Your selection' : 'No stand-in selected'),
    })),
  };
});

defineAction('return-brief', async (_, context) => {
  const ctx = await identity(context);
  const a = (await ownRecords(ctx)).filter(x => x.coverMapVersion && x.from <= today()).sort((x, y) => y.from.localeCompare(x.from))[0];
  if (!a) return { message: 'No current or past cover found for your account.' };
  // Rovo and MCP share a read-only operation. No transfer token is issued to an agent.
  const { rows, coverEvents } = await readReturn(a.id, ctx);
  const page = rows.slice(0, 25);
  return {
    from: a.from, through: a.to, status: a.status, arrivals: coverEvents.length, issues: rows.length,
    remaining: rows.length - page.length,
    rows: page.map(r => ({
      issue: r.item.key, title: r.item.title, status: r.item.status, source: r.via, decision: r.proposal,
    })),
    next: 'Open My return in Locum to check and take back selected issues after cover ends.',
  };
});

const issuePattern = /^[A-Z][A-Z0-9_]{0,39}-[1-9]\d{0,17}$/;
const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();

defineResolver('issue.preview', async (payload, ctx) => {
  signedIn(ctx);
  const raw = payload?.key;
  if (typeof raw !== 'string' || raw.length > 80 || !issuePattern.test(raw.trim().toUpperCase())) {
    throw new LocumFailure('invalid-input', 'Enter a Jira issue key such as PAY-123.');
  }
  const key = raw.trim().toUpperCase();
  const issue = await jiraApi.get(ctx.actor, '/rest/api/3/issue/' + key + '?fields=summary,project,components,labels');
  const f = issue?.fields;
  if (!text(issue?.key) || !issuePattern.test(issue.key) || !text(f?.summary) || !text(f?.project?.key) ||
      !Array.isArray(f.components ?? []) || !Array.isArray(f.labels ?? [])) {
    throw new LocumFailure('server', 'Jira did not return enough detail to preview this issue. Try again.', true);
  }
  return {
    key: issue.key, title: f.summary, projectKey: f.project.key,
    components: (f.components ?? []).map((c: { name?: unknown } | null) => c?.name).filter(text),
    labels: (f.labels ?? []).filter(text),
  };
});

// Use the Jira host's issue context. The property is informative and never authorizes a write.
defineResolver('issue.note', async (_, ctx) => {
  signedIn(ctx);
  if (!ctx.issueId || !/^\d+$/.test(ctx.issueId)) throw new LocumFailure('permission', 'Open the panel in a Jira issue.');
  const path = '/rest/api/3/issue/' + ctx.issueId;
  const issue = await jiraApi.get(ctx.actor, path + '?fields=assignee,status');
  const prop = await jiraApi.raw(ctx.actor, path + '/properties/locum.handoff');
  if (prop.status === 404) return null;
  if (!prop.ok) throw new LocumFailure('permission', 'Could not read this handoff note.');
  const n = prop.body?.value as HandoffNote;
  if (!n || !dateOk(n.until) || !text(n.to)) return null;
  const current = issue.fields.assignee;
  return {
    until: n.until, owner: current?.displayName || 'Unassigned', matched: current?.accountId === n.to,
    returned: !!n.returnedAt, done: issue.fields.status?.statusCategory?.key === 'done',
  };
});
