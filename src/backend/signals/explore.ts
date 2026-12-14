// TEMPORARY read-only explorer for the signals builder, reachable only through the development check trigger.
import { defineJob, jiraApi, confluenceApi, twg } from '../platform';

const short = (v: any): any => {
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return undefined;
  if (typeof v === 'string') return v.slice(0, 120);
  if (Array.isArray(v)) return v.slice(0, 4).map(short);
  if (typeof v === 'object') {
    if (v.displayName) return `user:${v.displayName}`;
    if (v.name && Object.keys(v).length > 3) return `name:${v.name}`;
    const o: any = {};
    for (const [k, x] of Object.entries(v)) { if (/self|avatar|icon|_links|expand/i.test(k)) continue; const s = short(x); if (s !== undefined) o[k] = s; }
    return Object.keys(o).length ? o : undefined;
  }
  return v;
};

defineJob('check:explore', async (body: any) => {
  const q = body.query || {};
  const as = q.as?.[0] || 'app';
  const kind = q.kind?.[0] || 'jira';
  const path = q.path?.[0] || '';
  if (kind === 'twg') {
    const r = await twg(as, 'explore', q.gql?.[0] || '', JSON.parse(q.vars?.[0] || '{}'));
    body.out.value = { state: r.state, error: r.error, data: short(r.data) };
    return;
  }
  let r: any;
  try {
    r = kind === 'conf' ? await confluenceApi.raw(as, path) : await jiraApi.raw(as, path);
  } catch (e: any) {
    body.out.value = { thrown: String(e?.message || e), cause: String(e?.cause?.message || e?.cause || ''), code: e?.code };
    return;
  }
  let b: any = r.body;
  if (q.compact?.[0] && b?.issues) b = b.issues.map((i: any) => ({ key: i.key, fields: short(i.fields) }));
  else if (q.compact?.[0]) b = short(b);
  const text = JSON.stringify(b);
  body.out.value = { status: r.status, ms: r.ms, body: text.length > 14000 ? text.slice(0, 14000) + '…' : b };
});
