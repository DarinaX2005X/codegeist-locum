// Product API adapters. Every Jira/Confluence/Teamwork Graph call goes through here, so timeouts,
// error mapping and identity (who acts) are decided once.
//   as: undefined → the current user (resolvers, actions); 'app' → the app (triggers, queues);
//       '<accountId>' → offline impersonation (only scopes with allowImpersonation in the manifest).
// Findings that shaped this file are in .vibemachina/PROBES.md.
import api, { assumeTrustedRoute } from '@forge/api';
import { LocumFailure } from './result';
import { log } from './log';

export type Actor = undefined | 'app' | string;

export interface ApiResponse<T = any> {
  status: number;
  ok: boolean;
  ms: number;
  body: T;
}

const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

function client(as: Actor) {
  if (as === 'app') return api.asApp();
  if (as) return api.asUser(as);
  return api.asUser();
}

type Init = { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: unknown; headers?: Record<string, string> };

async function call(product: 'jira' | 'confluence', as: Actor, path: string, init: Init = {}): Promise<ApiResponse> {
  const started = Date.now();
  const c = client(as);
  const request = product === 'jira' ? c.requestJira : c.requestConfluence;
  const body = init.body === undefined ? undefined : typeof init.body === 'string' ? init.body : JSON.stringify(init.body);
  const res = await request(assumeTrustedRoute(path), { method: init.method || 'GET', headers: { ...JSON_HEADERS, ...(init.headers || {}) }, body });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  const ms = Date.now() - started;
  if (ms > 5000) log.warn('api.slow', { product, path: path.split('?')[0], ms });
  return { status: res.status, ok: res.ok, ms, body: parsed };
}

/** Throws a LocumFailure with readable text for non-2xx. Use `jira.raw` when a status is an expected answer. */
function expectOk(product: string, path: string, r: ApiResponse): ApiResponse {
  if (r.ok) return r;
  const where = path.split('?')[0];
  const detail = { product, path: where, status: r.status, body: r.body };
  if (r.status === 401 || r.status === 403) throw new LocumFailure('permission', 'Locum does not have permission for this on your site.', false, detail);
  if (r.status === 404) throw new LocumFailure('not-found', 'That item no longer exists or is not visible to you.', false, detail);
  if (r.status === 409) throw new LocumFailure('conflict', 'Someone changed this at the same time. Reload and try again.', true, detail);
  if (r.status === 429) throw new LocumFailure('rate-limit', 'The site is busy. Locum will retry in a moment.', true, detail);
  if (r.status === 400) throw new LocumFailure('invalid-input', 'The site rejected this change.', false, detail);
  throw new LocumFailure('server', 'The site did not answer as expected. Try again.', true, detail);
}

export const jiraApi = {
  raw: (as: Actor, path: string, init?: Init) => call('jira', as, path, init),
  get: async <T = any>(as: Actor, path: string): Promise<T> => expectOk('jira', path, await call('jira', as, path)).body as T,
  post: async <T = any>(as: Actor, path: string, body: unknown): Promise<T> => expectOk('jira', path, await call('jira', as, path, { method: 'POST', body })).body as T,
  put: async <T = any>(as: Actor, path: string, body: unknown): Promise<T> => expectOk('jira', path, await call('jira', as, path, { method: 'PUT', body })).body as T,
  del: async (as: Actor, path: string): Promise<void> => {
    expectOk('jira', path, await call('jira', as, path, { method: 'DELETE' }));
  },
};

export const confluenceApi = {
  raw: (as: Actor, path: string, init?: Init) => call('confluence', as, path, init),
  get: async <T = any>(as: Actor, path: string): Promise<T> => expectOk('confluence', path, await call('confluence', as, path)).body as T,
  post: async <T = any>(as: Actor, path: string, body: unknown): Promise<T> => expectOk('confluence', path, await call('confluence', as, path, { method: 'POST', body })).body as T,
  put: async <T = any>(as: Actor, path: string, body: unknown): Promise<T> => expectOk('confluence', path, await call('confluence', as, path, { method: 'PUT', body })).body as T,
  del: async (as: Actor, path: string): Promise<void> => {
    expectOk('confluence', path, await call('confluence', as, path, { method: 'DELETE' }));
  },
};

export const enc = encodeURIComponent;

// ---------- Teamwork Graph ----------

export interface TwgResult<T = any> {
  state: 'ok' | 'empty' | 'error' | 'throttled' | 'unavailable';
  data?: T;
  edges: any[];
  hasNextPage: boolean;
  endCursor?: string;
  error?: string;
  requestId?: string;
}

/**
 * Teamwork Graph curated query. Only asUser (online or impersonated) has it: asApp does not.
 * Operation names must be `locum_<operation>` (operation ≥ 4 chars) or the API answers 200 with an error.
 * An empty result is ambiguous (no data / scope not granted / throttled): callers report it in SignalHealth.
 */
export async function twg<T = any>(as: Actor, operation: string, query: string, variables: Record<string, unknown> = {}): Promise<TwgResult<T>> {
  if (as === 'app') return { state: 'unavailable', edges: [], hasNextPage: false, error: 'Teamwork Graph needs a user identity' };
  const operationName = `locum_${operation}`;
  const text = query.replace(/query\s+OP\b/, `query ${operationName}`);
  try {
    const user = as ? api.asUser(as) : api.asUser();
    const res = await user.requestTeamworkGraph(text, variables, operationName);
    const json: any = await res.json().catch(() => null);
    const firstError = json?.errors?.[0];
    if (firstError) {
      const message = String(firstError.message || '');
      return { state: /rate|throttl/i.test(message) ? 'throttled' : 'error', edges: [], hasNextPage: false, error: message.slice(0, 300), requestId: json?.extensions?.request_id };
    }
    const data = json?.data;
    const key = data && Object.keys(data)[0];
    const conn = key ? data[key] : undefined;
    const edges = Array.isArray(conn?.edges) ? conn.edges : [];
    return { state: edges.length ? 'ok' : 'empty', data, edges, hasNextPage: !!conn?.pageInfo?.hasNextPage, endCursor: conn?.pageInfo?.endCursor, requestId: json?.extensions?.request_id };
  } catch (e) {
    return { state: 'error', edges: [], hasNextPage: false, error: String((e as Error)?.message || e).slice(0, 300) };
  }
}

export const ari = {
  user: (accountId: string) => `ari:cloud:identity::user/${accountId}`,
  issue: (cloudId: string, issueId: string) => `ari:cloud:jira:${cloudId}:issue/${issueId}`,
  page: (cloudId: string, pageId: string) => `ari:cloud:confluence:${cloudId}:page/${pageId}`,
  project: (cloudId: string, projectId: string) => `ari:cloud:jira:${cloudId}:project/${projectId}`,
};

/** Runs async work with bounded concurrency; keeps order. */
export async function mapLimit<A, B>(items: A[], limit: number, fn: (a: A, i: number) => Promise<B>): Promise<B[]> {
  const out: B[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}
