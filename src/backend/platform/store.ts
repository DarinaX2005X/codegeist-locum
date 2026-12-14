// Storage: Forge KVS. Entity names and key shapes are decided here, once.
// Rules from the probes: never read-modify-write a shared list from a trigger (concurrent handlers lose entries);
// one key per record; idempotency through keys written with FAIL_IF_EXISTS.
import { kvs, WhereConditions } from '@forge/kvs';

export { kvs, WhereConditions };

/** Key prefixes. One record per key; list by prefix with `listByPrefix`. */
export const keys = {
  absence: (id: string) => `absence:${id}`,
  coverMap: (absenceId: string) => `covermap:${absenceId}`,
  coverEvent: (absenceId: string, receivedAt: number, id: string) => `cev:${absenceId}:${String(receivedAt).padStart(15, '0')}:${hash(id)}`,
  coverEventsOf: (absenceId: string) => `cev:${absenceId}:`,
  coverEventIndex: (id: string) => `cevid:${hash(id)}`, // eventId → coverEvent key (for undo)
  activeAbsences: () => 'absences:active', // small cached list of accountIds away today, rebuilt by the daily trigger and on save
  plan: (id: string) => `plan:${id}`,
  planRows: (id: string, chunk: number) => `planrows:${id}:${chunk}`,
  run: (id: string) => `run:${id}`,
  transfer: (id: string) => `tr:${id}`,
  directory: (accountId: string) => `dir:${accountId}`,
  sample: () => 'sample:registry',
  backtest: (projectSetHash: string) => `backtest:${projectSetHash}`,
  once: (key: string) => `once:${hash(key)}`,
};

/**
 * Durable «do this once». Returns true the first time a key is claimed, false afterwards.
 * Used for: one act per event, one reply per thread per absence, one run per plan version, one note per row.
 */
export async function once(key: string, ttlDays = 120): Promise<boolean> {
  try {
    await kvs.set(keys.once(key), { at: Date.now(), key: key.slice(0, 300) }, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: ttlDays, unit: 'DAYS' } } as any);
    return true;
  } catch (e) {
    // FAIL_IF_EXISTS throws when the key is taken; any other failure must not pass as «already done».
    if ((await kvs.get(keys.once(key))) !== undefined) return false;
    throw e;
  }
}

/** Releases a once-key (used by undo and by a failed action that must be retryable). */
export async function release(key: string): Promise<void> {
  await kvs.delete(keys.once(key));
}

export async function listByPrefix<T>(prefix: string, limit = 100): Promise<{ key: string; value: T }[]> {
  const out: { key: string; value: T }[] = [];
  let cursor: string | undefined;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(Math.min(100, limit - out.length));
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany<T>();
    out.push(...page.results.map((r) => ({ key: r.key, value: r.value })));
    cursor = page.nextCursor;
  } while (cursor && out.length < limit);
  return out;
}

/** Short stable hash for keys (KVS keys ≤ 500 chars, so long ids are hashed). */
export function hash(s: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return h1.toString(36) + h2.toString(36);
}

export const newId = (prefix: string) => `${prefix}_${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`}`;
