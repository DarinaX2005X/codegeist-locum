// Small per-instance cache (Forge reuses warm instances), with an optional durable KVS copy for slow lookups.
// A cache key is overwritten whole, never read-modified-written, so concurrent triggers cannot lose entries.
import { kvs } from '../platform';

const mem = new Map<string, { at: number; value: unknown }>();

export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>, durable = false): Promise<T> {
  const hit = mem.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  if (durable) {
    const stored = await kvs.get<{ at: number; value: T }>(`cover:cache:${key}`).catch(() => undefined);
    if (stored && Date.now() - stored.at < ttlMs) {
      mem.set(key, stored);
      return stored.value;
    }
  }
  const value = await load();
  const rec = { at: Date.now(), value };
  mem.set(key, rec);
  if (durable) await kvs.set(`cover:cache:${key}`, rec).catch(() => undefined);
  return value;
}
