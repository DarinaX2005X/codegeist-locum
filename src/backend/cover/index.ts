// Feature entry: 02.3 live cover. Catch, route, reply; CoverEvent; undo.
// Registers the product-event handlers, the cover.events / cover.undo resolvers, and development check steps
// (`check:cover-*`, run through the locum-check web trigger) that prove the round trip on the live site.
import type { CoverEvent } from '../../shared/types';
import { defineEventHandler, defineResolver, keys, listByPrefix, log, LocumFailure } from '../platform';
import { handleConfluenceEvent, handleJiraEvent, undoEvent, type Outcome } from './handle';
import { livePorts } from './live';
import { registerCoverChecks } from './checks';

function report(product: string, event: any, out: Outcome, ms: number) {
  if (out.status === 'ignored') return; // most site events are not for anyone out: stay quiet
  if (out.status === 'duplicate') return log.info('cover.duplicate', { product, type: event?.eventType, id: out.id });
  for (const ev of out.events) {
    log.info('cover.caught', { product, id: ev.id, trigger: ev.trigger, result: ev.result, cover: ev.cover, latencyMs: ev.latencyMs, handlerMs: ms, actions: ev.actions.map((a) => `${a.kind}:${a.status}`), error: ev.error });
  }
}

defineEventHandler('jira', async (event) => {
  const t = Date.now();
  try {
    report('jira', event, await handleJiraEvent(livePorts(), event), Date.now() - t);
  } catch (e) {
    log.error('cover.jira', { type: event?.eventType, issue: event?.issue?.key, error: String((e as Error)?.stack || e).slice(0, 1500) });
  }
});

defineEventHandler('confluence', async (event) => {
  const t = Date.now();
  try {
    report('confluence', event, await handleConfluenceEvent(livePorts(), event), Date.now() - t);
  } catch (e) {
    log.error('cover.confluence', { type: event?.eventType, content: event?.content?.id, error: String((e as Error)?.stack || e).slice(0, 1500) });
  }
});

/** CoverEvents, newest first: one absence, or every absence when none is given. */
export async function listCoverEvents(absenceId?: string, since?: string, limit = 300): Promise<CoverEvent[]> {
  const rows = await listByPrefix<CoverEvent>(absenceId ? keys.coverEventsOf(absenceId) : 'cev:', limit);
  const list = rows.map((r) => r.value).filter((e) => !!e && (!since || e.receivedAt >= since));
  return list.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
}

defineResolver('cover.events', async (payload) => listCoverEvents(payload?.absenceId, payload?.since));

defineResolver('cover.undo', async (payload, ctx) => {
  if (!payload?.eventId) throw new LocumFailure('invalid-input', 'Choose a catch to undo.');
  try {
    return await undoEvent(livePorts(), payload.eventId, ctx.accountId);
  } catch (e) {
    if ((e as Error)?.message === 'not-found') throw new LocumFailure('not-found', 'Locum has no record of this catch any more.');
    throw e;
  }
});

registerCoverChecks();
