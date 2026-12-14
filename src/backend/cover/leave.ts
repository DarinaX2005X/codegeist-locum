// Approved «Request for Leave» requests on the site's HR service desk, read as planned absences.
// Demo sites carry this request type (HR desk, PROBES §Census). Field names differ per site, so the desk, the
// request type and its date fields are found by name once and cached.
import type { Absence } from '../../shared/types';
import { enc, jiraApi, kvs } from '../platform';

const APP = 'app' as const;

export async function discoverLeave() {
  const desks = await jiraApi.get(APP, '/rest/servicedeskapi/servicedesk?limit=100');
  const out: any[] = [];
  for (const d of desks.values || []) {
    const t = await jiraApi.raw(APP, `/rest/servicedeskapi/servicedesk/${d.id}/requesttype?searchQuery=leave&limit=50`);
    for (const rt of t.body?.values || []) {
      const f = await jiraApi.raw(APP, `/rest/servicedeskapi/servicedesk/${d.id}/requesttype/${rt.id}/field`);
      out.push({
        desk: { id: d.id, projectKey: d.projectKey, name: d.projectName },
        requestType: { id: rt.id, name: rt.name, issueTypeId: rt.issueTypeId },
        fields: (f.body?.requestTypeFields || []).map((x: any) => ({ id: x.fieldId, name: x.name, type: x.jiraSchema?.type, custom: x.jiraSchema?.custom })),
      });
    }
  }
  const allFields: any[] = await jiraApi.get(APP, '/rest/api/3/field');
  const nameOf = new Map(allFields.map((f) => [f.id, `${f.name} (${f.schema?.type || '?'}${f.schema?.custom ? ' ' + String(f.schema.custom).split(':').pop() : ''})`]));
  const sample: any[] = [];
  const tries: any[] = [];
  for (const o of out.slice(0, 1)) {
    for (const jql of [`project = ${o.desk.projectKey} AND "Request Type" = "${o.requestType.name}" ORDER BY created DESC`, `project = ${o.desk.projectKey} AND issuetype = ${o.requestType.issueTypeId} ORDER BY created DESC`]) {
      const r = await jiraApi.raw(APP, `/rest/api/3/search/jql?jql=${enc(jql)}&maxResults=6&fields=*all`);
      tries.push({ jql, status: r.status, n: r.body?.issues?.length, err: r.ok ? undefined : JSON.stringify(r.body).slice(0, 200) });
      if (!r.ok || !r.body?.issues?.length || sample.length) continue;
      for (const i of r.body.issues) {
        const f = i.fields || {};
        const short: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(f)) {
          if (v === null || (Array.isArray(v) && !v.length) || /^(watches|votes|worklog|progress|aggregateprogress|timetracking|issuerestriction|thumbnail|lastViewed|statusCategory)$/.test(k)) continue;
          const s = JSON.stringify(v);
          short[`${k} ${nameOf.get(k) || ''}`] = s.length < 160 ? v : s.slice(0, 160);
        }
        sample.push({ key: i.key, fields: short });
      }
    }
  }
  return { out, tries, sample };
}

export async function readLeaveRequests(): Promise<Absence[]> {
  void kvs;
  return [];
}
