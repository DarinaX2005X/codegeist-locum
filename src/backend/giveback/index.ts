import { signedIn } from '../absence/store';
import { randomInt } from 'node:crypto';
import type { Absence, CoverEvent, ItemRef, ReturnRow } from '../../shared/types';
import { defineResolver, getResolver, jiraApi, kvs, LocumFailure, mapLimit, type CallContext } from '../platform';
import { actorOnly, check, issueId, locked, mine, selection } from '../handoff/guard';
import { history, start, type Target } from '../handoff/transfer';
import { issueToWorkItem, ISSUE_FIELDS } from '../signals/normalize';

type Source = {
  ref: ItemRef;
  via: ReturnRow['via'];
  at: string;
  cover: string;
  assigned: boolean;
  status?: string;
  eventId?: string;
};
type Snapshot = { actor: string; absenceId: string; targets: Target[] };

async function sources(a: Absence, events: CoverEvent[]) {
  const out = new Map<ItemRef, Source>();
  const returned = new Map<ItemRef, string>();
  function add(row: Source) {
    const previous = out.get(row.ref);
    // A mention or a watch can never grant a right to take an issue back.
    // Keep the newest actual transfer even if a later mention hit that thread.
    if (!previous || (row.assigned && !previous.assigned) ||
        (row.assigned === previous.assigned && row.at > previous.at)) out.set(row.ref, row);
  }
  for (const s of await history(a)) {
    for (const t of s.transfers) {
      if (t.status !== 'verified' || !t.verifiedAt) continue;
      if (s.returning) {
        if (t.verifiedAt > (returned.get(t.rowId) ?? '')) returned.set(t.rowId, t.verifiedAt);
      } else if (t.from === a.accountId) {
        add({ ref: t.rowId, via: 'hand-off', at: t.verifiedAt, cover: t.to, assigned: true, status: t.statusFrom });
      }
    }
  }
  for (const e of events) {
    if (!/^jira:issue:[0-9]+$/.test(e.source.threadRef)) continue;
    const assigned = e.trigger === 'assigned' && e.result !== 'undone' && e.undo?.result !== 'ok' &&
      e.actions.some(x => x.kind === 'assign' && x.status === 'ok' && x.before === a.accountId && x.after === e.cover);
    add({ ref: e.source.threadRef, via: 'live', at: e.receivedAt, cover: e.cover ?? '', assigned, eventId: e.id });
  }
  for (const row of out.values()) if ((returned.get(row.ref) ?? '') >= row.at) row.assigned = false;
  return [...out.values()];
}

type JiraRow = {
  id: string;
  fields: {
    status: { statusCategory: { key: string } };
    comment?: { comments?: { created: string; author?: { accountId?: string } }[] };
  };
};

async function readIssues(ctx: CallContext, rows: Source[]) {
  const items = new Map<ItemRef, JiraRow>();
  const ids = rows.map(r => issueId(r.ref));
  // A fresh GET avoids showing the previous assignee when the Jira search
  // index has not caught up yet. Batch the larger worklists.
  if (ids.length <= 20) {
    await mapLimit(ids, 5, async id => {
      try {
        const issue = await jiraApi.get<JiraRow>(ctx.actor, '/rest/api/3/issue/' + id + '?fields=' + ISSUE_FIELDS + ',comment');
        if (String(issue?.id) === id) items.set(('jira:issue:' + id) as ItemRef, issue);
      } catch (error) {
        if (!(error instanceof LocumFailure) || !['permission', 'not-found'].includes(error.code)) throw error;
      }
    });
    return items;
  }
  const batches: string[][] = [];
  while (ids.length) batches.push(ids.splice(0, 50));
  await mapLimit(batches, 4, async batch => {
    let nextPageToken: string | undefined;
    do {
      const page: { issues: JiraRow[]; nextPageToken?: string } = await jiraApi.post(ctx.actor, '/rest/api/3/search/jql', {
        jql: 'id IN (' + batch.join(',') + ')', fields: [...ISSUE_FIELDS.split(','), 'comment'],
        maxResults: batch.length, nextPageToken,
      });
      check(Array.isArray(page?.issues), 'Jira could not confirm the current issues. Refresh your desk.');
      for (const issue of page.issues) items.set(('jira:issue:' + issue.id) as ItemRef, issue);
      nextPageToken = page.nextPageToken;
    } while (nextPageToken);
  });
  return items;
}

// Pure read path for My return, Rovo and MCP. Only the UI can request a transfer snapshot.
export async function readReturn(absenceId: string, ctx: CallContext) {
  const a = await mine(absenceId, signedIn(ctx));
  const getEvents = getResolver('cover.events');
  if (!getEvents) throw new LocumFailure('not-configured', 'Live activity is unavailable.');
  const coverEvents = (await getEvents({ absenceId }, ctx)).filter(e => e.absenceId === a.id && e.absent === a.accountId);
  const refs = await sources(a, coverEvents);
  const issues = await readIssues(ctx, refs);
  const rows: ReturnRow[] = [];
  const targets: Target[] = [];
  for (const source of refs) {
    const issue = issues.get(source.ref);
    if (!issue) continue; // Deleted or no longer visible to this user.
    const item = issueToWorkItem(issue, ctx.siteUrl || '');
    const category = issue.fields?.status?.statusCategory?.key;
    const canReturn = (category === 'new' || category === 'indeterminate') && source.assigned &&
      !!source.cover && item.owner === source.cover && item.owner !== a.accountId;
    const resolved = category === 'done';
    const updates = (issue.fields.comment?.comments ?? []).filter(c => Date.parse(c.created) >= Date.parse(source.at));
    const actors = new Set(updates.map(c => c.author?.accountId).filter((id): id is string => !!id));
    rows.push({
      ref: item.ref, item, via: source.via, coverEventId: source.eventId, coveredBy: source.cover,
      whileAway: { statusFrom: source.status, statusTo: item.status, comments: updates.length, actors: [...actors], resolved },
      proposal: resolved ? 'done' : canReturn ? 'give-back' : 'keep-with-cover',
      decision: { selected: canReturn },
    });
    if (canReturn) targets.push({ ref: item.ref, from: source.cover, to: a.accountId, status: item.status });
  }
  rows.sort((a, b) => Number(b.decision.selected) - Number(a.decision.selected) ||
    Number(a.whileAway.resolved) - Number(b.whileAway.resolved) ||
    (a.item.due ?? '9999').localeCompare(b.item.due ?? '9999'));
  return { rows, coverEvents, targets };
}

defineResolver('return.compute', async ({ absenceId }, ctx) => {
  const { rows, coverEvents, targets } = await readReturn(absenceId, ctx);
  const version = randomInt(1, 2 ** 47);
  const id = 'pad_' + version;
  await kvs.set<Snapshot>(id, { actor: ctx.accountId, absenceId, targets },
    { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 30, unit: 'MINUTES' } });
  return { id, absenceId, version, rows, coverEvents };
});

defineResolver('return.apply', async ({ absenceId, version, rowIds }, ctx) => {
  check(Number.isSafeInteger(version) && version > 0, 'Refresh to choose the issues to take back.');
  const ids = selection(rowIds);
  const id = 'pad_' + version;
  return locked(id, async () => {
    const a = await mine(absenceId, signedIn(ctx));
    const saved = await kvs.get<Snapshot>(id);
    if (!saved || saved.absenceId !== absenceId) throw new LocumFailure('conflict', 'Refresh the return brief to see current assignees.');
    actorOnly(saved.actor, ctx.accountId);
    const rows = saved.targets.filter(row => ids.has(row.ref));
    check(rows.length === ids.size, 'Choose only unfinished issues still with the person who covered them.');
    return start(a, id, version, rows, true);
  });
});
