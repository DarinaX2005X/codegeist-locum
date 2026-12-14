// The one envelope every resolver and action returns, and the one way to turn a failure into product text.
import type { ErrorCode, LocumError, Result } from '../../shared/types';
import { log } from './log';

export class LocumFailure extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string, // readable product text, shown to the person
    public readonly retryable = false,
    public readonly detail?: unknown, // diagnostics: logged, never shown
  ) {
    super(message);
  }
}

export const ok = <T>(data: T): Result<T> => ({ ok: true, data });

export function fail(code: ErrorCode, message: string, retryable = false, ref = newRef()): Result<never> {
  return { ok: false, error: { code, message, retryable, ref } };
}

export function newRef(): string {
  return `ref_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/** Runs a handler and maps any throw to a readable error with a log reference. */
export async function result<T>(name: string, fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return ok(await fn());
  } catch (e) {
    const ref = newRef();
    if (e instanceof LocumFailure) {
      log.warn(name, { ref, code: e.code, message: e.message, detail: e.detail });
      return { ok: false, error: { code: e.code, message: e.message, retryable: e.retryable, ref } };
    }
    log.error(name, { ref, error: String((e as Error)?.stack || e).slice(0, 2000) });
    const error: LocumError = { code: 'server', message: 'Something went wrong on our side. Try again; if it repeats, send us this reference.', retryable: true, ref };
    return { ok: false, error };
  }
}

/** Pending capability: an honest state for routes whose builder has not landed yet. */
export function pending(what: string): never {
  throw new LocumFailure('not-configured', `${what} is not built yet.`, false);
}
