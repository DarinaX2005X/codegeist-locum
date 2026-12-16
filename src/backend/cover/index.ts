// Feature entry: 02.3 live cover. Catch, route, reply; CoverEvent; undo.
// Registers the product-event handlers, and the cover.events / cover.undo resolvers.
import type { CoverEvent } from '../../shared/types';
import { canReadSource } from './access';
import { ownAbsence, ownRecords, signedIn } from '../absence/store';
import { defineEventHandler, defineResolver, keys, listByPrefix, log, LocumFailure, mapLimit } from '../platform';
import { handleConfluenceEvent, handleJiraEvent, undoEvent, type Outcome } from './handle';
import { livePorts } from './live';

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

/** The caller establishes ownership before querying the absence prefix. */
async function listCoverEvents(absenceId: string, since?: string): Promise<CoverEvent[]> {
  const rows = await listByPrefix<CoverEvent>(keys.coverEventsOf(absenceId), Number.MAX_SAFE_INTEGER);
  const list = rows.map((r) => r.value).filter((e) => !!e && (!since || e.receivedAt >= since));
  return list.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
}

defineResolver('cover.events', async (payload, ctx) => {
  const account = signedIn(ctx);
  if (payload?.since !== undefined && (typeof payload.since !== 'string' || !Number.isFinite(Date.parse(payload.since)))) {
    throw new LocumFailure('invalid-input', 'Choose a valid start time.');
  }
  const since = payload?.since ? new Date(payload.since).toISOString() : undefined;
  const absences = payload?.absenceId !== undefined
    ? [await ownAbsence(payload.absenceId, ctx)]
    : (await ownRecords(ctx)).filter(a => a.coverMapVersion);
  const byAbsence = await mapLimit(absences, 4, a => listCoverEvents(a.id, since));
  const mine = byAbsence.flat().filter(e => e.absent === account).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  const refs = [...new Set(mine.map(e => e.source.ref))];
  const access = await mapLimit(refs, 6, r => canReadSource(ctx.actor, r));
  const visible = new Set(refs.filter((_, i) => access[i]));
  return mine.filter(e => visible.has(e.source.ref));
});

defineResolver('cover.undo', async (payload, ctx) => {
  const account = signedIn(ctx);
  if (!payload?.eventId || typeof payload.eventId !== 'string' || payload.eventId.length > 512) throw new LocumFailure('invalid-input', 'Choose a catch to undo.');
  try {
    const p = livePorts();
    const event = await p.getEvent(payload.eventId);
    if (!event || event.id !== payload.eventId || event.absent !== account) throw new Error('not-found');
    await ownAbsence(event.absenceId, ctx);
    if (!await canReadSource(ctx.actor, event.source.ref)) throw new Error('not-found');
    return await undoEvent(p, payload.eventId, account);
  } catch (e) {
    if ((e as Error)?.message === 'not-found') throw new LocumFailure('not-found', 'Locum has no record of this catch any more.');
    throw e;
  }
});
