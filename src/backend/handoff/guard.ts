import type { Absence, ItemRef } from '../../shared/types';
import { keys, kvs, LocumFailure } from '../platform';

export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new LocumFailure('invalid-input', message);
}

export function actorOnly(owner: unknown, actor: string) {
  if (!actor || actor === 'app' || actor !== owner) {
    throw new LocumFailure('permission', 'Only the person going out can manage their own work.');
  }
}

export function validId(id: string) {
  check(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,190}$/.test(id), 'Invalid identifier. Reopen Locum.');
}

export function issueId(ref: ItemRef) {
  check(typeof ref === 'string' && /^jira:issue:[0-9]+$/.test(ref), 'Choose a Jira issue.');
  return ref.slice('jira:issue:'.length);
}

export function selection(rowIds: ItemRef[] | undefined) {
  check(Array.isArray(rowIds) && rowIds.length > 0 && rowIds.length <= 150, 'Choose at least one issue and at most 150.');
  rowIds.forEach(issueId);
  const ids = new Set(rowIds);
  check(ids.size === rowIds.length, 'An issue was selected more than once.');
  return ids;
}

export async function mine(absenceId: string, actor: string) {
  validId(absenceId);
  const a = await kvs.get<Absence>(keys.absence(absenceId));
  actorOnly(a?.accountId, actor);
  if (!a || a.id !== absenceId || a.createdBy !== actor) throw new LocumFailure('not-found', 'Reopen your absence.');
  return a;
}

export function validPhase(a: Absence, returning: boolean) {
  if (!returning && !a.coverMapVersion) throw new LocumFailure('conflict', 'Confirm your cover map before handing off issues.');
  const closed = a.status === 'cancelled' || a.status === 'ended' || a.to < new Date().toISOString().slice(0, 10);
  if (closed !== returning) throw new LocumFailure('conflict', returning
    ? 'Stop live cover first so new assignments stay with you.'
    : 'This absence has ended. No further work can be handed off.');
}

// UI changes race across tabs. Reserve a short exclusive section for the version
// check plus metadata update. The queue owns the run from dispatch to completion.
export async function locked<T>(id: string, work: () => Promise<T>): Promise<T> {
  validId(id);
  const key = 'move-edit:' + id;
  for (let wait = 0; ; wait++) {
    try {
      await kvs.set(key, true, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 1, unit: 'MINUTES' } });
      break;
    } catch (e) {
      if (await kvs.get(key) === undefined && wait > 0) throw e;
      if (wait === 4) throw new LocumFailure('conflict', 'Another change is saving. Try again in a moment.', true);
      await new Promise(resolve => setTimeout(resolve, 120 * (wait + 1)));
    }
  }
  try { return await work(); } finally { await kvs.delete(key); }
}

