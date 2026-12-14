// The I/O of the signals builder: one function per source, each returning plain data or throwing.
// Budgeting, fallbacks and notes are decided by the caller (build.ts).
import { ari, confluenceApi, enc, jiraApi, twg, type Actor, type TwgResult } from '../platform';
import type { ActivityItem, SignalHealth } from '../../shared/types';
import { ISSUE_FIELDS, adfToText, decisionIsApproved, leaveDates, pageRef, toIso, type LeaveFound } from './normalize';

// ---------- Jira ----------

export async function searchIssues(as: Actor, jql: string, max: number, extraFields = ''): Promise<any[]> {
  const fields = extraFields ? `${ISSUE_FIELDS},${extraFields}` : ISSUE_FIELDS;
  const r = await jiraApi.get(as, `/rest/api/3/search/jql?jql=${enc(jql)}&maxResults=${Math.min(100, max)}&fields=${enc(fields)}`);
  return r?.issues || [];
}

export const quote = (keys: string[]) => keys.map((k) => `"${k.replace(/"/g, '')}"`).join(',');

export async function siteInfo(as: Actor): Promise<{ baseUrl: string }> {
  const r = await jiraApi.get(as, '/rest/api/3/serverInfo');
  return { baseUrl: String(r?.baseUrl || '') };
}

export async function myTimeZone(as: Actor): Promise<string | undefined> {
  if (as === 'app') return undefined;
  const r = await jiraApi.get(as, '/rest/api/3/myself');
  return r?.timeZone;
}

export async function usersByIds(as: Actor, ids: string[]): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += 40) {
    const chunk = ids.slice(i, i + 40);
    const qs = chunk.map((id) => `accountId=${enc(id)}`).join('&');
    const r = await jiraApi.get(as, `/rest/api/3/user/bulk?${qs}&maxResults=${chunk.length}`);
    out.push(...(r?.values || []));
  }
  return out;
}

export async function assignableIn(as: Actor, projectKey: string): Promise<any[]> {
  const r = await jiraApi.get(as, `/rest/api/3/user/assignable/search?project=${enc(projectKey)}&maxResults=100`);
  return Array.isArray(r) ? r : [];
}

// ---------- Confluence ----------

export type ConfluenceProbe = SignalHealth['confluence'];

export async function probeConfluence(as: Actor): Promise<ConfluenceProbe> {
  const r = await confluenceApi.raw(as, '/wiki/api/v2/spaces?limit=1');
  if (r.ok) return 'ok';
  if (r.status === 401 || r.status === 403) return 'no-permission';
  return 'not-connected';
}

/** Pages a person last edited or created (CQL contributor), newest first. */
export async function contributedPages(as: Actor, accountId: string, limit: number): Promise<{ items: ActivityItem[]; ids: string[] }> {
  const cql = `type = page AND contributor = "${accountId}" ORDER BY lastmodified DESC`;
  const r = await confluenceApi.get(as, `/wiki/rest/api/content/search?cql=${enc(cql)}&limit=${limit}&expand=space,version`);
  const items: ActivityItem[] = [];
  const ids: string[] = [];
  for (const p of r?.results || []) {
    ids.push(String(p.id));
    items.push({
      ref: pageRef(p.id),
      actor: accountId,
      role: 'contributor',
      at: toIso(p.version?.when) || new Date(0).toISOString(),
      spaceKey: p.space?.key,
      components: [],
      labels: [],
      linkedTo: [],
    });
  }
  return { items, ids };
}

/** Everyone who saved a version of a page (REST fallback for Teamwork Graph page contributors). */
export async function pageVersionAuthors(as: Actor, pageId: string): Promise<string[]> {
  const r = await confluenceApi.get(as, `/wiki/api/v2/pages/${enc(pageId)}/versions?limit=50`);
  return [...new Set<string>((r?.results || []).map((v: any) => v.authorId).filter(Boolean))];
}

// ---------- Teamwork Graph ----------

const TWG_SINCE = 'P1095D'; // the demo seed is a year old; a calendar window of 90 days would show nothing

const Q = {
  teams: `query OP($userId: ID!) { atlassianUserInTeams(userId: $userId, first: 25) { edges { node { __typename ... on AtlassianTeam { id } } } pageInfo { hasNextPage endCursor } } }`,
  members: `query OP($teamAri: ID!) { atlassianTeamMembers(teamAri: $teamAri, first: 50) { edges { node { __typename ... on AtlassianUser { accountId name } } } pageInfo { hasNextPage endCursor } } }`,
  content: `query OP($userId: ID!, $since: String) { atlassianUserContent(userId: $userId, first: 25, since: $since, roles: [CREATED, UPDATED]) { edges { node { __typename ... on ConfluencePage { id } } } pageInfo { hasNextPage endCursor } } }`,
  contentBare: `query OP($userId: ID!) { atlassianUserContent(userId: $userId, first: 25, roles: [CREATED]) { edges { node { __typename ... on ConfluencePage { id } } } pageInfo { hasNextPage endCursor } } }`,
  contributors: `query OP($id: ID!) { confluencePageContributors(id: $id, first: 25) { edges { node { __typename ... on AtlassianUser { accountId name } } } pageInfo { hasNextPage endCursor } } }`,
};

export interface TwgSubject {
  calls: { state: TwgResult['state']; error?: string }[];
  teams: { id: string; members: string[] }[];
  pageAris: string[];
}

export async function twgSubject(as: Actor, subject: string): Promise<TwgSubject> {
  const calls: TwgSubject['calls'] = [];
  const keep = (r: TwgResult) => { calls.push({ state: r.state, error: r.error }); return r; };
  const userId = ari.user(subject);
  const teamsRes = keep(await twg(as, 'teams', Q.teams, { userId }));
  const teamAris = teamsRes.edges.map((e: any) => e?.node?.id).filter(Boolean) as string[];
  const [membersRes, contentRes] = await Promise.all([
    Promise.all(teamAris.slice(0, 8).map((teamAri) => twg(as, 'members', Q.members, { teamAri }))),
    twg(as, 'content', Q.content, { userId, since: TWG_SINCE }),
  ]);
  let content = contentRes;
  if (content.state === 'error') content = await twg(as, 'contentbare', Q.contentBare, { userId }); // older schema without `since`
  keep(content);
  const teams = membersRes.map((r, i) => {
    keep(r);
    const members = r.edges.map((e: any) => e?.node?.accountId).filter(Boolean) as string[];
    return { id: String(teamAris[i]).split('/').pop() || teamAris[i], members: [...new Set(members)].sort() };
  });
  const pageAris = content.edges.filter((e: any) => e?.node?.__typename === 'ConfluencePage').map((e: any) => e.node.id as string);
  return { calls, teams, pageAris };
}

/** page id (last segment of the ARI) → account ids that contributed, via Teamwork Graph. */
export async function twgPageContributors(as: Actor, pageAri: string): Promise<{ id: string; who: string[]; call: { state: TwgResult['state']; error?: string } }> {
  const r = await twg(as, 'contributors', Q.contributors, { id: pageAri });
  const who = r.edges.map((e: any) => e?.node?.accountId).filter(Boolean) as string[];
  return { id: pageAri.split('/').pop() || pageAri, who: [...new Set(who)], call: { state: r.state, error: r.error } };
}

// ---------- JSM: approved «Request for Leave» ----------

const LEAVE_TYPE = /^\s*request for leave\s*$/i;

/** Finds the request type by its name on every service desk, reads its requests and keeps the approved ones with dates. */
export async function approvedLeaveRequests(as: Actor, window: { from: string; to: string }): Promise<{ found: LeaveFound[]; typeFound: boolean; skipped: number }> {
  const desks = (await jiraApi.get(as, '/rest/servicedeskapi/servicedesk?limit=50'))?.values || [];
  const types: { deskId: string; typeId: string }[] = [];
  await Promise.all(desks.map(async (d: any) => {
    const r = await jiraApi.raw(as, `/rest/servicedeskapi/servicedesk/${d.id}/requesttype?limit=100&searchQuery=${enc('Leave')}`);
    for (const t of r.body?.values || []) if (LEAVE_TYPE.test(t.name)) types.push({ deskId: String(d.id), typeId: String(t.id) });
  }));
  const found: LeaveFound[] = [];
  let skipped = 0;
  for (const t of types) {
    const r = await jiraApi.get(as, `/rest/servicedeskapi/request?serviceDeskId=${t.deskId}&requestTypeId=${t.typeId}&requestOwnership=ALL_REQUESTS&expand=requestFieldValues,status&limit=50`);
    for (const req of r?.values || []) {
      const dates = leaveDates(req.requestFieldValues || []);
      const accountId = req.reporter?.accountId;
      if (!dates.from || !dates.to || !accountId) { skipped++; continue; }
      if (dates.to < window.from || dates.from > window.to) continue;
      const approvals = (await jiraApi.raw(as, `/rest/servicedeskapi/request/${req.issueId}/approval`)).body?.values || [];
      const approved = decisionIsApproved(approvals, req.currentStatus?.status || '');
      found.push({
        accountId, from: dates.from, to: dates.to, issueId: String(req.issueId), issueKey: req.issueKey, approved,
        note: adfToText((req.requestFieldValues || []).find((f: any) => /reason|description|summary/i.test(f.label || ''))?.value).slice(0, 200) || undefined,
      });
    }
  }
  return { found: found.filter((f) => f.approved), typeFound: types.length > 0, skipped };
}
