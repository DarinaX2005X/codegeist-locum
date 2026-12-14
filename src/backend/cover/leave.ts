// Approved «Request for Leave» requests on the site's HR service desk, read as planned absences.
// Demo sites carry this request type (HR desk, PROBES §Census). What the live site showed: the request type
// keeps its answers in a form the REST API does not expose, has no approval step, and ends «Resolved».
// So a request counts when it is done and not declined; its dates come from a date field named like
// start/end (or the due date as the last day), else from the request's own text («21 Dec 2026 to 5 Jan 2027»).
// A request without readable dates is not guessed into an absence.
import type { Absence } from '../../shared/types';
import { enc, jiraApi } from '../platform';
import { DEFAULT_POLICY } from './policy';
import { cached } from './cache';

const APP = 'app' as const;
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

interface LeaveSource {
  projectKey: string;
  requestTypeName: string;
  startField?: string;
  endField?: string;
}

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Dates written in text, in order: 2026-12-21, 21 Dec 2026, Dec 21, 2026, 21/12/2026. */
export function datesInText(text: string): string[] {
  const out: { at: number; d: string }[] = [];
  const s = String(text || '');
  for (const m of s.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) out.push({ at: m.index!, d: iso(+m[1], +m[2], +m[3]) });
  for (const m of s.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})\b/g)) {
    const mo = MON.indexOf(m[2].toLowerCase());
    if (mo >= 0) out.push({ at: m.index!, d: iso(+m[3], mo + 1, +m[1]) });
  }
  for (const m of s.matchAll(/\b([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/g)) {
    const mo = MON.indexOf(m[1].toLowerCase());
    if (mo >= 0) out.push({ at: m.index!, d: iso(+m[3], mo + 1, +m[2]) });
  }
  for (const m of s.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)) out.push({ at: m.index!, d: iso(+m[3], +m[2], +m[1]) });
  return out.sort((a, b) => a.at - b.at).map((x) => x.d).filter((d) => !Number.isNaN(Date.parse(d)));
}

const textOfAdf = (n: any): string => (!n ? '' : typeof n === 'string' ? n : n.type === 'text' ? n.text || '' : Array.isArray(n.content) ? n.content.map(textOfAdf).join(' ') : '');

/** One leave request → an absence, or null when it is not approved or has no readable dates. */
export function leaveAbsence(issue: any, src: LeaveSource): Absence | null {
  const f = issue?.fields || {};
  const who = f.reporter?.accountId;
  if (!who) return null;
  const status = `${f.status?.name || ''} ${f.resolution?.name || ''}`;
  if (/declin|reject|cancel|won.?t|denied/i.test(status)) return null;
  if (f.status?.statusCategory?.key !== 'done' && !/approved/i.test(status)) return null;
  let from: string | undefined = src.startField ? String(f[src.startField] || '').slice(0, 10) || undefined : undefined;
  let to: string | undefined = src.endField ? String(f[src.endField] || '').slice(0, 10) || undefined : undefined;
  if (!to && f.duedate) to = String(f.duedate).slice(0, 10);
  if (!from || !to) {
    const dates = datesInText(`${f.summary || ''} ${textOfAdf(f.description)}`);
    from = from || dates[0];
    to = to || dates[dates.length - 1];
  }
  if (!from || !to || to < from) return null;
  return {
    id: `leave_${issue.id}`,
    accountId: who,
    from,
    to,
    kind: 'leave',
    note: `${issue.key}: ${f.summary || 'Request for Leave'}`,
    status: 'planned',
    policy: DEFAULT_POLICY,
    source: 'jsm-request',
    sourceRef: `jira:issue:${issue.id}`,
    planIds: [],
    createdBy: who,
    createdAt: String(f.created || ''),
  };
}

async function leaveSources(): Promise<LeaveSource[]> {
  return cached(
    'leaveSources',
    6 * 3600_000,
    async () => {
      const out: LeaveSource[] = [];
      const desks = await jiraApi.raw(APP, '/rest/servicedeskapi/servicedesk?limit=100');
      for (const d of desks.body?.values || []) {
        const t = await jiraApi.raw(APP, `/rest/servicedeskapi/servicedesk/${d.id}/requesttype?searchQuery=leave&limit=20`);
        for (const rt of t.body?.values || []) {
          if (!/leave|vacation|holiday|time off|pto/i.test(rt.name)) continue;
          const f = await jiraApi.raw(APP, `/rest/servicedeskapi/servicedesk/${d.id}/requesttype/${rt.id}/field`);
          const fields: any[] = f.body?.requestTypeFields || [];
          const dateFields = fields.filter((x) => /date/.test(String(x.jiraSchema?.type || '')));
          const start = dateFields.find((x) => /start|from|first|begin/i.test(x.name));
          const end = dateFields.find((x) => /end|until|to\b|last|return|back/i.test(x.name) && x !== start);
          out.push({ projectKey: d.projectKey, requestTypeName: rt.name, startField: start?.fieldId, endField: end?.fieldId });
        }
      }
      return out;
    },
    true,
  );
}

/** Approved leave on every leave request type of the site, cached for five minutes. */
export async function readLeaveRequests(): Promise<Absence[]> {
  return cached(
    'leaveAbsences',
    5 * 60_000,
    async () => {
      const out: Absence[] = [];
      for (const src of await leaveSources()) {
        const extra = [src.startField, src.endField].filter(Boolean).join(',');
        const jql = `project = "${src.projectKey}" AND "Request Type" = "${src.requestTypeName}" AND updated >= -180d ORDER BY updated DESC`;
        const r = await jiraApi.raw(APP, `/rest/api/3/search/jql?jql=${enc(jql)}&maxResults=100&fields=summary,description,reporter,status,resolution,duedate,created${extra ? `,${extra}` : ''}`);
        for (const issue of r.body?.issues || []) {
          const a = leaveAbsence(issue, src);
          if (a) out.push(a);
        }
      }
      return out;
    },
    true,
  );
}

/** Diagnostics for the check step: where leave is read from and what it gives today. */
export async function discoverLeave() {
  return { sources: await leaveSources(), absences: await readLeaveRequests() };
}
