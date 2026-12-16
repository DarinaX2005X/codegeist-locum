// Use the installation-scoped KVS, never state shared across warm invocations.
// A cache key is overwritten whole, never read-modified-written, so concurrent triggers cannot lose entries.
import { kvs } from '../platform';

export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>, durable = false): Promise<T> {
  if (durable) {
    const stored = await kvs.get<{ at: number; value: T }>(`cover:cache:${key}`).catch(() => undefined);
    if (stored && Date.now() - stored.at < ttlMs) {
      return stored.value;
    }
  }
  const value = await load();
  const rec = { at: Date.now(), value };
  if (durable) await kvs.set(`cover:cache:${key}`, rec).catch(() => undefined);
  return value;
}
