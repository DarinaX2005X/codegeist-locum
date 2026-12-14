// Resolver registry. A feature module calls defineResolver(name, fn) at import time; src/backend/index.ts
// imports the feature modules once. Names and payload/data shapes come from ResolverMap in shared/types.ts.
import type { ResolverData, ResolverName, ResolverPayload } from '../../shared/types';

export interface CallContext {
  accountId: string; // the person using Locum (never taken from the payload)
  /** Pass this as the `as` argument of jiraApi/confluenceApi/twg for calls «as the user»:
   *  undefined in the UI (online asUser), the accountId in the judge check (offline impersonation). */
  actor?: string;
  cloudId: string;
  siteUrl?: string;
  extensionType?: string; // jira:globalPage, jira:issueContext, …
  issueId?: string;
  issueKey?: string;
}

export type ResolverFn<N extends ResolverName> = (payload: ResolverPayload<N>, ctx: CallContext) => Promise<ResolverData<N>>;

const registry = new Map<ResolverName, ResolverFn<any>>();

export function defineResolver<N extends ResolverName>(name: N, fn: ResolverFn<N>): void {
  registry.set(name, fn);
}

export function getResolver<N extends ResolverName>(name: N): ResolverFn<N> | undefined {
  return registry.get(name) as ResolverFn<N> | undefined;
}

export function registeredNames(): ResolverName[] {
  return [...registry.keys()];
}

// ---------- Non-resolver entry points: product events, queues, schedules, actions, the check ----------
import type { ActionKey } from '../../shared/types';

export type ProductEvent = Record<string, any> & { eventType: string };
export type EventHandler = (event: ProductEvent, context: Record<string, any>) => Promise<void>;
export type JobHandler = (body: Record<string, any>, context: Record<string, any>) => Promise<void>;
export type ActionHandler = (payload: Record<string, any>, context: Record<string, any>) => Promise<unknown>;

const events: { jira?: EventHandler; confluence?: EventHandler } = {};
const jobs = new Map<string, JobHandler>(); // job type → handler; queues: 'transfer' and 'jobs'
const schedules: { daily: (() => Promise<void>)[]; weekly: (() => Promise<void>)[] } = { daily: [], weekly: [] };
const actions = new Map<ActionKey, ActionHandler>();

export const defineEventHandler = (product: 'jira' | 'confluence', fn: EventHandler) => { events[product] = fn; };
export const getEventHandler = (product: 'jira' | 'confluence') => events[product];
export const defineJob = (type: string, fn: JobHandler) => { jobs.set(type, fn); };
export const getJob = (type: string) => jobs.get(type);
export const defineSchedule = (when: 'daily' | 'weekly', fn: () => Promise<void>) => { schedules[when].push(fn); };
export const getSchedules = (when: 'daily' | 'weekly') => schedules[when];
export const defineAction = (key: ActionKey, fn: ActionHandler) => { actions.set(key, fn); };
export const getAction = (key: ActionKey) => actions.get(key);
