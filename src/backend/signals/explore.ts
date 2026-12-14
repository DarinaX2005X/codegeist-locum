// TEMPORARY read-only explorer for the signals builder, reachable only through the development check trigger.
import { defineJob, jiraApi, confluenceApi, twg } from '../platform';

defineJob('check:explore', async (body: any, context: any) => {
  const q = body.query || {};
  const as = q.as?.[0] || 'app';
  const kind = q.kind?.[0] || 'jira';
  const path = q.path?.[0] || '';
  if (kind === 'twg') {
    const r = await twg(as, 'explore', q.gql?.[0] || '', JSON.parse(q.vars?.[0] || '{}'));
    body.out.value = { state: r.state, error: r.error, data: r.data };
    return;
  }
  const r = kind === 'conf' ? await confluenceApi.raw(as, path) : await jiraApi.raw(as, path);
  const text = JSON.stringify(r.body);
  body.out.value = { status: r.status, ms: r.ms, body: text.length > 12000 ? text.slice(0, 12000) + '…' : r.body };
});
