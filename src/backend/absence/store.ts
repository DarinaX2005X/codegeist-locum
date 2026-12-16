import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import type { Absence, CoverMap } from '../../shared/types';
import { kvs, keys, LocumFailure, type CallContext } from '../platform';

export const today = () => new Date().toISOString().slice(0, 10);
export const dateOk = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(value)) return false;
  const d = new Date(value);
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === value;
};

export function signedIn(ctx: CallContext): string {
  if (!ctx.accountId || typeof ctx.accountId !== 'string' || ctx.accountId === 'app' ||
      (ctx.actor !== undefined && ctx.actor !== ctx.accountId)) {
    throw new LocumFailure('permission', 'Open Locum in Jira while signed in.');
  }
  return ctx.accountId;
}

export function current(a: Absence): Absence {
  const day = today();
  if (a.status === 'cancelled' || a.status === 'ended') return a;
  return { ...a, status: a.to < day ? 'ended' : !a.coverMapVersion || a.from > day ? 'planned' : 'active' };
}

export async function ownAbsence(id: string, ctx: CallContext): Promise<Absence> {
  const user = signedIn(ctx);
  if (typeof id !== 'string' || !/^abs_[\w-]{1,100}$/.test(id)) throw new LocumFailure('invalid-input', 'Choose an absence.');
  const a = await kvs.get<Absence>(keys.absence(id));
  if (!a || a.id !== id || a.accountId !== user || a.createdBy !== user) {
    throw new LocumFailure('not-found', 'This absence is not on your desk.');
  }
  return current(a);
}

// A direct owner index provides read-after-write consistency for board and overlap checks.
// Prefix queries are eventually consistent on Forge.
const owner = (ctx: CallContext) => createHash('sha256').update(signedIn(ctx)).digest('hex');
export const indexKey = (ctx: CallContext) => 'desk:' + owner(ctx);

export async function ownRecords(ctx: CallContext): Promise<Absence[]> {
  const rows = (await kvs.get<Absence[]>(indexKey(ctx))) ?? [];
  return rows.filter(a => a.accountId === ctx.accountId && a.createdBy === ctx.accountId).map(current);
}

// All writes to a desk take the same short lease. External reads stay outside
// this section. The lease outlives a UI invocation, even if it is terminated.
export async function updating<T>(ctx: CallContext, run: () => Promise<T>): Promise<T> {
  const key = 'edit:' + owner(ctx);
  try {
    await kvs.set(key, Date.now(), { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 60, unit: 'SECONDS' } });
  } catch (e) {
    if (await kvs.get(key)) throw new LocumFailure('conflict', 'Another change is saving. Refresh your desk and try again.', true);
    throw e;
  }
  try { return await run(); }
  finally { await kvs.delete(key); }
}

type StoredMap = CoverMap | { gzip: string };
export async function readMap(id: string) {
  const data = await kvs.get<StoredMap>(keys.coverMap(id));
  if (!data) return null;
  return 'gzip' in data ? JSON.parse(gunzipSync(Buffer.from(data.gzip, 'base64')).toString()) as CoverMap : data;
}

export function encodeMap(map: CoverMap): StoredMap {
  const json = JSON.stringify(map);
  if (Buffer.byteLength(json) < 200_000) return map;
  // Large teams repeat the same evidence for each runner-up. Keep the references intact.
  const gzip = gzipSync(json).toString('base64');
  if (gzip.length > 230_000) throw new LocumFailure('invalid-input', 'This cover map is too large. Try a shorter absence.');
  return { gzip };
}

export async function writeRecord(ctx: CallContext, a: Absence, rows: Absence[], map?: CoverMap, replaceDraft?: Absence) {
  const updated = [a, ...rows.filter(r => r.id !== a.id && r.id !== replaceDraft?.id)];
  const tx = kvs.transact().set(keys.absence(a.id), a).set(indexKey(ctx), updated);
  if (replaceDraft) tx.delete(keys.absence(replaceDraft.id)).delete(keys.coverMap(replaceDraft.id));
  if (map) tx.set(keys.coverMap(a.id), encodeMap(map));
  await tx.execute();
}

