import { ownRecords, signedIn } from '../absence/store';
import { Queue } from '@forge/events';
import type { Absence, HandoffNote, ItemRef, Transfer, TransferRun } from '../../shared/types';
import {
  defineJob, defineResolver, hash, jiraApi, keys, kvs, listByPrefix,
  LocumFailure, log, once,
} from '../platform';
import { actorOnly, check, issueId, locked, mine, selection, validId, validPhase } from './guard';

export interface Target { ref: ItemRef; from: string; to: string; status?: string }
type Tracked = Transfer & { statusFrom?: string };
interface State {
  absenceId: string;
  until: string;
  returning: boolean;
  run: TransferRun;
  transfers: Tracked[];
}

const latest = (absenceId: string, returning: boolean) => (returning ? 'lastreturn:' : 'lasthandoff:') + absenceId;
const prefix = (absenceId: string) => 'run_' + hash(absenceId) + '_';
export const runId = (absenceId: string, planId: string, version: number) => prefix(absenceId) + planId + '_v' + version;
const now = () => new Date().toISOString();
const counts = () => ({ queued: 0, writing: 0, verifying: 0, verified: 0, mismatch: 0, failed: 0, manual: 0 });

export async function findRun(id: string, accountId: string) {
  validId(id);
  const state = await kvs.get<State>(keys.run(id));
  if (state) actorOnly(state.run.startedBy, accountId);
  return state;
}

export async function history(a: Absence) {
  const entries = await listByPrefix<State>(keys.run(prefix(a.id)), 1001);
  check(entries.length < 1001, 'Too many handoffs for one absence. Review your issues in Jira.');
  // Prefix queries are eventually consistent. Read the latest handoff and
  // return by exact key too, so the first refresh after a run sees its result.
  const byId = new Map(entries.map(r => [r.value.run.id, r.value]));
  await Promise.all([false, true].map(async returning => {
    const id = await kvs.get<string>(latest(a.id, returning));
    const fresh = id && await findRun(id, a.accountId);
    if (fresh) byId.set(fresh.run.id, fresh);
  }));
  return [...byId.values()].filter(s => s.absenceId === a.id && s.run.startedBy === a.accountId);
}

async function save(s: State) {
  const tally = counts();
  for (const t of s.transfers) tally[t.status]++;
  s.run.counts = tally;
  if (tally.queued + tally.writing + tally.verifying === 0) s.run.finishedAt = now();
  else delete s.run.finishedAt;
  await kvs.set(keys.run(s.run.id), s);
}

async function dispatch(s: State) {
  // Only one worker per person, including jobs from different plans. A repeated
  // queue delivery reads existing progress. It never takes targets from the job.
  await save(s);
  try {
    await kvs.set(latest(s.absenceId, s.returning), s.run.id);
    await new Queue({ key: 'transfer' }).push({
      body: { type: 'locum-move', id: s.run.id },
      concurrency: { key: 'move-' + hash(s.run.startedBy), limit: 1 },
    });
  } catch {
    for (const t of s.transfers) if (t.status === 'queued') {
      t.status = 'failed';
      t.error = { code: 'server', message: 'The queue did not confirm this request. Check Jira and try again.', retryable: true };
    }
    await save(s);
  }
  return s.run;
}

export async function start(a: Absence, planId: string, version: number, rows: Target[], returning: boolean) {
  const id = runId(a.id, planId, version);
  selection(rows.map(r => r.ref));
  const prior = await findRun(id, a.accountId);
  if (prior) {
    if (prior.transfers.length !== rows.length || rows.some(({ ref, from, to }) =>
      !prior.transfers.some(t => t.rowId === ref && t.from === from && t.to === to))) {
      throw new LocumFailure('conflict', 'A different selection was submitted. Refresh to review the result.');
    }
    return prior.run;
  }
  validPhase(a, returning);
  const run: TransferRun = {
    id, planId, planVersion: version, startedAt: now(), startedBy: a.accountId, counts: counts(),
  };
  const transfers: Tracked[] = rows.map(({ ref, from, to, status }) => ({
    id: 'tr_' + id + '_' + hash(ref), runId: id, planId, rowId: ref,
    from, to, statusFrom: status, op: 'assign', status: 'queued', attempts: 0,
  }));
  return dispatch({ absenceId: a.id, until: a.to, returning, run, transfers });
}

defineResolver('transfer.status', async ({ runId }, ctx) => {
  const s = await findRun(runId, signedIn(ctx));
  if (!s) throw new LocumFailure('not-found', 'No transfer found. Reopen your handoff.');
  return { run: s.run, transfers: s.transfers };
});

defineResolver('transfer.retry', async ({ runId, rowIds }, ctx) => locked(runId, async () => {
  const ids = selection(rowIds);
  const s = await findRun(runId, signedIn(ctx));
  if (!s) throw new LocumFailure('not-found', 'No transfer found.');
  if (!s.run.finishedAt) return s.run;
  validPhase(await mine(s.absenceId, ctx.accountId), s.returning);
  for (const ref of ids) {
    const t = s.transfers.find(row => row.rowId === ref);
    check(t?.status === 'failed' && t.error?.retryable, 'Only retry failed changes. Refresh to review current assignees.');
    t.status = 'queued';
    delete t.error;
  }
  return dispatch(s);
}));

interface Fields {
  assignee: { accountId: string } | null;
  status: { statusCategory: { key: string } };
}

async function current(actor: string, path: string) {
  const { fields } = await jiraApi.get<{ fields: Fields }>(actor, path + '?fields=assignee,status');
  const category = fields?.status?.statusCategory?.key;
  check(category && 'assignee' in fields, 'Jira could not confirm the owner and status.');
  return { owner: fields.assignee?.accountId ?? null, open: category === 'new' || category === 'indeterminate' };
}

async function record(s: State, t: Tracked, path: string) {
  const actor = s.run.startedBy;
  const property = path + '/properties/locum.handoff';
  if (s.returning) {
    const saved = await jiraApi.get<{ value: HandoffNote }>(actor, property);
    if (saved.value?.from === t.to && saved.value.to === t.from && !saved.value.returnedAt)
      await jiraApi.put(actor, property, { ...saved.value, returnedAt: t.verifiedAt });
    return;
  }
  const note: HandoffNote = {
    planId: t.planId, runId: t.runId, from: t.from, to: t.to,
    until: s.until, reasonText: 'Selected for temporary cover.',
    evidence: [], context: [], openQuestions: [], handedAt: t.verifiedAt!,
  };
  await jiraApi.put(actor, property, note);
  if (await once('handoff-note:' + t.id)) {
    const comment = await jiraApi.post<{ id: string }>(actor, path + '/comment', {
      body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'Locum · ' },
        { type: 'mention', attrs: { id: t.to } },
        { type: 'text', text: ' is covering this issue through ' + s.until + '.' },
      ] }] },
      properties: [{ key: 'locum.note', value: { planId: t.planId, runId: t.runId } }],
    });
    t.noteCommentId = comment.id;
  }
}

function failed(t: Tracked, error: unknown, uncertain: boolean) {
  const problem = error instanceof LocumFailure ? error : null;
  const code = problem?.code;
  t.status = 'failed';
  t.error = {
    code: code === 'permission' || code === 'not-found' || code === 'conflict' || code === 'rate-limit' ? code : 'server',
    message: uncertain ? 'Jira did not confirm this change. Check the issue before starting a new handoff.'
      : code === 'rate-limit' ? 'Jira is busy. Retry shortly.'
      : problem?.message || 'Could not check this issue in Jira. Try again.',
    retryable: !uncertain && t.attempts < 3 && (problem?.retryable ?? true),
  };
}

async function move(s: State, t: Tracked) {
  const actor = s.run.startedBy;
  const path = '/rest/api/3/issue/' + issueId(t.rowId);
  let uncertain = false;
  try {
    actorOnly(s.returning ? t.to : t.from, actor);
    check(!!t.from && !!t.to && t.from !== t.to, 'Choose a different colleague.');
    const a = await mine(s.absenceId, actor);
    validPhase(a, s.returning);
    check(s.until === a.to, 'The absence changed. Refresh the handoff.');
    const desk = await ownRecords({ accountId: t.to, cloudId: '' });
    if (desk.some(entry => entry.coverMapVersion && entry.status === 'active'))
      throw new LocumFailure('conflict', 'The intended assignee is now away. Left this issue in place.');
    const before = await current(actor, path);
    if (before.owner !== t.from || !before.open)
      throw new LocumFailure('conflict', before.open ? 'The assignee changed. Left as is.' : 'Already closed. Left as is.');
    // Each explicit retry gets its own attempt number. Queue redeliveries keep
    // the same number, so a crashed worker can never reissue a previous PUT.
    if (!await once('assignment:' + t.id + ':' + t.attempts))
      throw new LocumFailure('conflict', 'Earlier change interrupted. Check this issue in Jira.');
    uncertain = true;
    try {
      await jiraApi.put(actor, path + '/assignee', { accountId: t.to });
    } catch (error) {
      if (error instanceof LocumFailure && error.code !== 'server') {
        uncertain = false;
        throw error;
      }
      // A network failure may occur after Jira accepted the write. Verify it.
    }
    const after = await current(actor, path);
    t.readBack = { field: 'assignee', expected: t.to, actual: after.owner };
    if (after.owner !== t.to) {
      t.status = 'mismatch';
      t.error = { code: 'conflict', message: 'The assignee in Jira differs from your choice. Check the issue.', retryable: false };
      return;
    }
    t.status = 'verified';
    t.verifiedAt = now();
  } catch (error) {
    failed(t, error, uncertain);
    return;
  }
  try {
    await record(s, t, path);
  } catch {
    // A note failure must never replay or hide a verified assignment.
    log.warn('handoff.note', { transfer: t.id });
    t.error = { code: 'unknown', message: 'Assignee verified. The handoff note could not be confirmed.', retryable: false };
  }
}

defineJob('locum-move', async body => {
  check(typeof body.id === 'string', 'Missing transfer.');
  validId(body.id);
  const s = await kvs.get<State>(keys.run(body.id));
  if (!s || s.run.finishedAt || s.run.id !== body.id) return;
  const waiting = s.transfers.filter(t => t.status === 'queued' || t.status === 'writing');
  const began = Date.now();
  for (let i = 0; i < waiting.length; i += 5) {
    if (Date.now() - began > 215000) {
      await dispatch(s);
      return;
    }
    const batch = waiting.slice(i, i + 5);
    for (const t of batch) if (t.status === 'queued') {
      t.attempts++;
      t.status = 'writing';
    }
    await save(s);
    await Promise.all(batch.map(t => move(s, t)));
    await save(s);
  }
});
