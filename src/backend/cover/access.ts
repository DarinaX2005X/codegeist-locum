import type { ItemRef } from '../../shared/types';
import { jiraApi, confluenceApi, enc, type Actor } from '../platform';

// Never rely on the app's broader read access when publishing replies or displaying history.
// Restricted comments cannot be answered with an unrestricted, issue-level reply.
export async function canReadSource(actor: Actor, ref: ItemRef, posting = false): Promise<boolean> {
  const [product, kind, id, comment] = ref.split(':');
  if (!id || !/^\d+$/.test(id)) return false;
  if (product === 'jira') {
    const path = '/rest/api/3/issue/' + enc(id);
    if (kind === 'issue') return (await jiraApi.raw(actor, path + '?fields=summary')).ok;
    if (kind !== 'comment' || !/^\d+$/.test(comment)) return false;
    const response = await jiraApi.raw(actor, path + '/comment/' + enc(comment));
    return response.ok && (!posting || (!response.body?.visibility && response.body?.jsdPublic !== false));
  }
  if (product !== 'confluence') return false;
  if (kind === 'page') return (await confluenceApi.raw(actor, '/wiki/api/v2/pages/' + enc(id))).ok;
  if (kind !== 'comment') return false;
  for (const type of ['footer-comments', 'inline-comments']) {
    if ((await confluenceApi.raw(actor, '/wiki/api/v2/' + type + '/' + enc(id))).ok) return true;
  }
  return false;
}

