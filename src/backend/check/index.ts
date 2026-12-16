// Non-mutating development probes. onCheck authenticates and allowlists the actor.
// The desk probe lives next to the board and cover-map implementation.
import { defineJob, jiraApi, LocumFailure } from '../platform';

defineJob('check:ping', async (body) => {
  const { query, out } = body as { query: { as: string[] }; out: { value?: unknown } };
  const actor = query.as[0];
  if (!actor || actor === 'app') throw new LocumFailure('permission', 'The check needs an allowlisted user.');
  const me = await jiraApi.get(actor, '/rest/api/3/myself');
  if (me?.accountId !== actor || me.accountType !== 'atlassian' || me.active === false) {
    throw new LocumFailure('permission', 'The test identity is not an active Atlassian account.');
  }
  out.value = { accountType: me.accountType, identityMatched: true };
});
