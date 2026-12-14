// Forge entry points. Every function in manifest.yml points here; features register themselves
// (src/backend/features.ts imports each feature's index.ts) and this file only dispatches.
// Owner: lead-tech. A builder never edits this file or the manifest; a new entry point is asked from lead-tech.
import Resolver from '@forge/resolver';
import { timingSafeEqual } from 'crypto';
import type { ActionKey, ResolverName } from '../shared/types';
import { ROUTES } from '../shared/types';
import './features';
import {
  getAction, getEventHandler, getJob, getResolver, getSchedules, LocumFailure, log, result, type CallContext,
} from './platform';

const RESOLVER_NAMES: ResolverName[] = [
  'site.health', 'people.list', 'directory.setRole', 'board.get', 'absence.save', 'absence.cancel', 'absence.importLeaveRequests',
  'leave.config.get', 'leave.config.set', 'leave.requests',
  'cover.compute', 'cover.get', 'cover.decide', 'cover.events', 'cover.undo',
  'plan.compute', 'plan.get', 'plan.decide', 'transfer.apply', 'transfer.status', 'transfer.retry',
  'return.compute', 'return.apply', 'backtest.run', 'backtest.get', 'audit.list', 'audit.csv',
  'sample.create', 'sample.status', 'sample.remove',
];

function callContext(context: any): CallContext {
  const ext = context?.extension || {};
  return {
    accountId: context?.accountId,
    cloudId: context?.cloudId,
    siteUrl: context?.siteUrl,
    extensionType: ext.type,
    issueId: ext.issue?.id,
    issueKey: ext.issue?.key,
  };
}

const resolver = new Resolver();
for (const name of RESOLVER_NAMES) {
  resolver.define(name, async ({ payload, context }) =>
    result(name, async () => {
      const fn = getResolver(name);
      if (!fn) throw new LocumFailure('not-configured', 'This part of Locum is not built yet.');
      return fn(payload as any, callContext(context));
    }),
  );
}
resolver.define('app.routes', async () => ({ ok: true, data: ROUTES }));

/** UI resolvers: global page and issue panel. */
export const resolverHandler = resolver.getDefinitions();

/** Product events (trigger modules). Errors are logged; Forge retries only on InvocationError. */
export async function onJiraEvent(event: any, context: any): Promise<void> {
  const fn = getEventHandler('jira');
  if (!fn) return;
  await fn(event, context);
}

export async function onConfluenceEvent(event: any, context: any): Promise<void> {
  const fn = getEventHandler('confluence');
  if (!fn) return;
  await fn(event, context);
}

/** Queues: body = { type, ...payload }. */
async function runJob(queue: string, event: any, context: any) {
  const body = event?.body ?? event?.payload ?? event;
  const fn = getJob(body?.type);
  if (!fn) {
    log.warn('job.unknown', { queue, type: body?.type });
    return;
  }
  await fn(body, context);
}
export const onTransferQueue = (event: any, context: any) => runJob('transfer', event, context);
export const onJobsQueue = (event: any, context: any) => runJob('jobs', event, context);

/** Scheduled triggers. */
export async function onDaily(): Promise<void> {
  for (const fn of getSchedules('daily')) await fn().catch((e) => log.error('schedule.daily', { error: String(e) }));
}
export async function onWeekly(): Promise<void> {
  for (const fn of getSchedules('weekly')) await fn().catch((e) => log.error('schedule.weekly', { error: String(e) }));
}

/** Rovo agent and MCP actions: one function per action key, same implementation for both. */
function action(key: ActionKey) {
  return async (payload: any, context: any) => {
    const fn = getAction(key);
    if (!fn) return { status: 'not-built', message: `The ${key} action is not built yet.` };
    try {
      return await fn(payload || {}, context || {});
    } catch (e) {
      const message = e instanceof LocumFailure ? e.message : 'Locum could not complete this action.';
      log.error(`action.${key}`, { error: String((e as Error)?.stack || e).slice(0, 1500) });
      return { status: 'error', message };
    }
  };
}
export const actionWhoCovers = action('who-covers');
export const actionTeamAvailability = action('team-availability');
export const actionMarkOut = action('mark-out');
export const actionRouteItem = action('route-item');
export const actionProposeHandOff = action('propose-hand-off');
export const actionApplyHandOff = action('apply-hand-off');
export const actionReturnBrief = action('return-brief');

/**
 * Judge-path check web trigger. Refused (404, no detail) unless all hold:
 *  - the app runs in the DEVELOPMENT environment (production is deployed without this module anyway);
 *  - header `x-locum-check` equals LOCUM_CHECK_TOKEN (constant-time compare; never in the query string);
 *  - the `as` account to impersonate is in LOCUM_CHECK_AS (comma-separated allowlist, development variable).
 */
function sameSecret(given: string | undefined, expected: string | undefined): boolean {
  if (!given || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Environment of this deployment: DEVELOPMENT, STAGING or PRODUCTION ('' when unknown). */
function environmentType(context: any): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const api = require('@forge/api');
    const t = api.getAppContext?.()?.environmentType;
    if (t) return String(t);
  } catch {
    /* fall through */
  }
  return String(context?.environmentType || context?.installation?.environmentType || '');
}

export async function onCheck(request: any, context: any) {
  const json = (statusCode: number, body: unknown) => ({ statusCode, headers: { 'Content-Type': ['application/json'] }, body: JSON.stringify(body) });
  const notFound = () => json(404, { error: 'not found' });
  if (environmentType(context).toUpperCase() !== 'DEVELOPMENT') return notFound();
  const headers = request?.headers || {};
  const token = (headers['x-locum-check'] || headers['X-Locum-Check'])?.[0];
  if (!sameSecret(token, process.env.LOCUM_CHECK_TOKEN)) return notFound();
  const as = request?.queryParameters?.as?.[0];
  const allowed = String(process.env.LOCUM_CHECK_AS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (as && !allowed.includes(as)) return json(403, { error: 'account not allowed for the check' });
  const step = request?.queryParameters?.step?.[0] || 'ping';
  if (!/^[a-z-]{2,20}$/.test(step)) return notFound();
  const fn = getJob(`check:${step}`);
  if (!fn) return json(200, { step, status: 'pending', message: 'step not built yet' });
  const out: { value?: unknown } = {};
  try {
    await fn({ type: `check:${step}`, query: request.queryParameters || {}, out }, context);
    return json(200, { step, status: 'ok', ...((out.value as object) || {}) });
  } catch (e) {
    return json(200, { step, status: 'failed', message: String((e as Error)?.message || e) });
  }
}
