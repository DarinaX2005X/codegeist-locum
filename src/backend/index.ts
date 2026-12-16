// Forge entry points. Every function in manifest.yml points here; features register themselves
// (src/backend/features.ts imports each feature's index.ts) and this file only dispatches.
// Owner: lead-tech. A builder never edits this file or the manifest; a new entry point is asked from lead-tech.
import Resolver from '@forge/resolver';
import { timingSafeEqual } from 'crypto';
import type { ActionKey, ResolverName } from '../shared/types';
import './features';
import {
  getAction, getEventHandler, getJob, getResolver, registeredNames, LocumFailure, log, result, type CallContext,
} from './platform';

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
for (const name of registeredNames()) {
  const fn = getResolver(name as ResolverName)!;
  resolver.define(name, async ({ payload, context }) =>
    result(name, async () => fn(payload as any, callContext(context))),
  );
}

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

// Only a transfer job belongs on this queue. It never dispatches development checks.
export async function onTransferQueue(event: any, context: any) {
  const body = event?.body ?? event?.payload ?? event;
  if (body?.type !== 'locum-move') throw new LocumFailure('invalid-input', 'Unknown transfer job.');
  const move = getJob('locum-move');
  if (!move) throw new LocumFailure('not-configured', 'Transfers are unavailable.');
  await move(body, context);
}

/** Rovo agent and MCP actions: one function per action key, same implementation for both. */
function action(key: ActionKey) {
  return async (payload: any, context: any) => {
    const fn = getAction(key);
    if (!fn) return { status: 'error', message: 'This action is unavailable.' };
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
  if (!as || !allowed.includes(as)) return json(403, { error: 'account not allowed for the check' });
  const step = request?.queryParameters?.step?.[0] || 'ping';
  if (step !== 'ping' && step !== 'desk') return notFound();
  const fn = getJob(`check:${step}`);
  if (!fn) return notFound();
  const out: { value?: unknown } = {};
  try {
    await fn({ type: `check:${step}`, query: { as: [as] }, out }, context);
    return json(200, { step, status: 'ok', ...((out.value as object) || {}) });
  } catch (e) {
    return json(200, { step, status: 'failed', message: e instanceof LocumFailure ? e.message : 'Check failed. Inspect the developer logs.' });
  }
}
