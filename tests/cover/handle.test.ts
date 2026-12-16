import { describe, expect, it } from 'vitest';
import { handleConfluenceEvent, handleJiraEvent, undoEvent } from '../../src/backend/cover/handle';
import { replyText } from '../../src/backend/cover/text';
import { absence, ADA, addIssue, ALANA, APP, DARINA, makeSite, mentionEvent, MITCH } from './fake';

const textOf = (adf: any) =>
  adf.content.map((p: any) => p.content.map((n: any) => (n.type === 'mention' ? n.attrs.text : n.text)).join('')).join('\n');

describe('live cover: Jira mention', () => {
  it('replies once, adds the cover as a watcher and records the catch with latency', async () => {
    const { site, ports } = makeSite();
    const issue = addIssue(site);
    const out = await handleJiraEvent(ports, mentionEvent(issue, [ALANA]));
    expect(out.status).toBe('caught');
    const ev = out.status === 'caught' ? out.events[0] : null!;
    expect(ev.result).toBe('routed');
    expect(ev.cover).toBe(MITCH);
    expect(ev.topic).toBe('project:FAC');
    expect(ev.trigger).toBe('mentioned-comment');
    expect(ev.latencyMs).toBe(300);
    expect(ev.source.threadRef).toBe('jira:issue:10042');
    expect(issue.watchers).toEqual([MITCH]);
    expect(issue.comments).toHaveLength(1);
    expect(textOf(issue.comments[0].body)).toBe(
      'Alana is out of office and back on Wed 6 Jan.\n@Mitch Davis covers Facilities for Alana and is now watching this issue, so your question has reached Mitch.',
    );
    // The reply mentions the cover and never the absent person.
    expect(JSON.stringify(issue.comments[0].body)).toContain(`"id":"${MITCH}"`);
    expect(JSON.stringify(issue.comments[0].body)).not.toContain(`"id":"${ALANA}"`);
    expect(site.events.size).toBe(1);
  });

  it('does not post when the source is restricted or the cover cannot read it', async () => {
    const { site, ports } = makeSite();
    const issue = addIssue(site);
    ports.canReadSource = async () => false;
    await handleJiraEvent(ports, mentionEvent(issue, [ALANA]));
    expect(site.events.size).toBe(0);
    ports.canReadSource = async actor => actor === ALANA;
    const out = await handleJiraEvent(ports, mentionEvent(issue, [ALANA]));
    expect(out.status === 'caught' && out.events[0].error).toContain('cannot read');
    expect(issue.comments).toHaveLength(0);
    expect(issue.watchers).toHaveLength(0);
  });

  it('will not notify a runner-up when the user intentionally leaves a topic open', async () => {
    const { site, ports } = makeSite();
    const issue = addIssue(site);
    const row = site.maps.abs_1!.assignments.find(a => a.topic === 'project:FAC')!;
    row.cover = null;
    row.changedByUser = true;
    await handleJiraEvent(ports, mentionEvent(issue, [ALANA]));
    expect(textOf(issue.comments[0].body)).not.toContain('@');
    expect(issue.watchers).toHaveLength(0);
  });

  it('never reports an unverified watcher as added', async () => {
    const { site, ports } = makeSite();
    const issue = addIssue(site);
    ports.jira.addWatcher = async () => {};
    const out = await handleJiraEvent(ports, mentionEvent(issue, [ALANA]));
    expect(out.status === 'caught' && out.events[0].actions[0]).toMatchObject({kind:'watch', status:'failed'});
    expect(textOf(issue.comments[0].body)).not.toContain('now watching');
  });

  it('a repeated identical event does nothing', async () => {
    const { site, ports } = makeSite();
    const issue = addIssue(site);
    await handleJiraEvent(ports, mentionEvent(issue, [ALANA]));
    const calls = site.calls.length;
    const again = await handleJiraEvent(ports, mentionEvent(issue, [ALANA]));
    expect(again.status).toBe('duplicate');
    expect(site.calls.length).toBe(calls);
    expect(site.events.size).toBe(1);
    expect(issue.comments).toHaveLength(1);
  });

  it('a second mention in the same thread is recorded but posts no second reply', async () => {
    const { site, ports } = makeSite();
    const issue = addIssue(site);
    await handleJiraEvent(ports, mentionEvent(issue, [ALANA]));
    const out = await handleJiraEvent(ports, mentionEvent(issue, [ALANA], { comment: { id: '5002' }, timestamp: String(Date.parse('2026-12-14T10:00:05Z')) }));
    const ev = out.status === 'caught' ? out.events[0] : null!;
    expect(ev.actions.find((a) => a.kind === 'reply')).toMatchObject({ status: 'skipped', detail: 'thread already answered' });
    expect(ev.actions.find((a) => a.kind === 'watch')).toMatchObject({ status: 'skipped', detail: 'already watching' });
    expect(ev.result).toBe('skipped');
    expect(issue.comments).toHaveLength(1);
    expect(site.events.size).toBe(2);
  });

  it('never catches its own activity, but catches a person acting through impersonation', async () => {
    const { site, ports } = makeSite();
    const issue = addIssue(site);
    expect((await handleJiraEvent(ports, mentionEvent(issue, [ALANA], { atlassianId: APP, selfGenerated: true }))).status).toBe('ignored');
    expect((await handleJiraEvent(ports, mentionEvent(issue, [ALANA], { atlassianId: undefined, selfGenerated: true, comment: { id: '9' } }))).status).toBe('ignored');
    expect(issue.comments).toHaveLength(0);
    const out = await handleJiraEvent(ports, mentionEvent(issue, [ALANA], { atlassianId: DARINA, selfGenerated: true }));
    expect(out.status).toBe('caught');
  });

  it('ignores mentions of people who are in, and absences that are not active today', async () => {
    const { site, ports } = makeSite();
    const issue = addIssue(site);
    expect((await handleJiraEvent(ports, mentionEvent(issue, [MITCH]))).status).toBe('ignored');
    site.absences = [absence({ from: '2026-12-20' })];
    expect((await handleJiraEvent(ports, mentionEvent(issue, [ALANA]))).status).toBe('ignored');
    expect(site.calls).toEqual([]);
  });

  it('reply only: replies with the cover mentioned and changes nothing else', async () => {
    const { site, ports } = makeSite();
    site.absences = [absence({ policy: { mode: 'reply-only', pass: { assignment: 'assign', mention: 'watch', approval: 'add-approver' }, replyOncePerThread: true } })];
    const issue = addIssue(site, { assignee: ALANA });
    const out = await handleJiraEvent(ports, { eventType: 'avi:jira:assigned:issue', timestamp: '1797242404000', atlassianId: DARINA, issue: { id: issue.id, key: issue.key, fields: { assignee: { accountId: ALANA } } } });
    const ev = out.status === 'caught' ? out.events[0] : null!;
    expect(ev.result).toBe('replied');
    expect(issue.assignee).toBe(ALANA);
    expect(issue.watchers).toEqual([]);
    expect(textOf(issue.comments[0].body)).toContain('@Mitch Davis covers Facilities for Alana and can pick this up while Alana is away.');
  });
});

describe('live cover: assignment and undo', () => {
  const assigned = (issueId: string, key: string) => ({
    eventType: 'avi:jira:assigned:issue',
    timestamp: String(Date.parse('2026-12-14T10:00:03Z')),
    atlassianId: DARINA,
    issue: { id: issueId, key },
    changelog: { items: [{ field: 'assignee', from: null, to: ALANA }] },
  });

  it('assigns to the cover for the most specific topic, reads it back, then undo restores it and posts nothing', async () => {
    const { site, ports } = makeSite();
    const issue = addIssue(site, { assignee: ALANA, components: ['Refunds'] });
    const out = await handleJiraEvent(ports, assigned(issue.id, issue.key));
    const ev = out.status === 'caught' ? out.events[0] : null!;
    expect(ev.topic).toBe('component:FAC:Refunds');
    expect(ev.result).toBe('routed');
    expect(issue.assignee).toBe(MITCH);
    expect(ev.actions[0]).toMatchObject({ kind: 'assign', status: 'ok', before: ALANA, after: MITCH });
    expect(textOf(issue.comments[0].body)).toContain('@Mitch Davis covers Refunds for Alana, so this issue is now assigned to Mitch.');
    expect(issue.handoff?.coverEventId).toBe(ev.id);

    const undone = await undoEvent(ports, ev.id, DARINA);
    expect(undone.result).toBe('undone');
    expect(undone.undo).toMatchObject({ result: 'ok', by: DARINA });
    expect(undone.undo?.detail).toContain('reply deleted');
    expect(issue.assignee).toBe(ALANA);
    expect(issue.comments).toHaveLength(0);
    expect(issue.handoff).toBeNull();
    const calls = site.calls.length;
    expect((await undoEvent(ports, ev.id, DARINA)).result).toBe('undone');
    expect(site.calls.length).toBe(calls);
    // After undo the thread may be answered again by a new catch.
    const again = await handleJiraEvent(ports, mentionEvent(issue, [ALANA]));
    expect(again.status === 'caught' && again.events[0].actions.some((a) => a.kind === 'reply' && a.status === 'ok')).toBe(true);
  });

  it('undo leaves an assignee alone when someone changed it since', async () => {
    const { site, ports } = makeSite();
    const issue = addIssue(site, { assignee: ALANA });
    const out = await handleJiraEvent(ports, assigned(issue.id, issue.key));
    const ev = out.status === 'caught' ? out.events[0] : null!;
    issue.assignee = ADA;
    const undone = await undoEvent(ports, ev.id, DARINA);
    expect(issue.assignee).toBe(ADA);
    expect(undone.undo?.detail).toContain('changed since');
  });

  it('a failed assignment is kept with a readable cause and the reply does not claim it moved', async () => {
    const { site, ports } = makeSite();
    site.failAssign = true;
    const issue = addIssue(site, { assignee: ALANA });
    const out = await handleJiraEvent(ports, assigned(issue.id, issue.key));
    const ev = out.status === 'caught' ? out.events[0] : null!;
    expect(ev.actions[0]).toMatchObject({ kind: 'assign', status: 'failed' });
    expect(ev.error).toContain('could not assign FAC-7');
    expect(ev.result).toBe('replied');
    expect(textOf(issue.comments[0].body)).not.toContain('now assigned');
  });

  it('skips an assignment that already moved to someone else', async () => {
    const { site, ports } = makeSite();
    const issue = addIssue(site, { assignee: MITCH });
    expect((await handleJiraEvent(ports, assigned(issue.id, issue.key))).status).toBe('ignored');
  });
});

describe('live cover: who covers', () => {
  it('a held topic stays private and does not notify the fallback', async () => {
    const { site, ports } = makeSite();
    const issue = addIssue(site, { labels: ['nordea'] });
    const out = await handleJiraEvent(ports, mentionEvent(issue, [ALANA]));
    const ev = out.status === 'caught' ? out.events[0] : null!;
    expect(ev.cover).toBeNull();
    expect(ev.actions.map((a) => a.kind)).toEqual(['reply']);
    expect(issue.watchers).toEqual([]);
    expect(textOf(issue.comments[0].body)).toBe(
      'Alana is out of office and back on Wed 6 Jan.\nOnly Alana has worked on Nordea reconciliation, so this waits until Alana is back.',
    );
  });

  it('a cover who is out too is replaced by the fallback, never routed to', async () => {
    const { site, ports } = makeSite();
    site.absences.push(absence({ id: 'abs_2', accountId: MITCH }));
    site.maps.abs_1!.fallback = ADA;
    const issue = addIssue(site);
    const out = await handleJiraEvent(ports, mentionEvent(issue, [ALANA]));
    const ev = out.status === 'caught' ? out.events[0] : null!;
    expect(ev.cover).toBe(ADA);
    expect(issue.watchers).toEqual([ADA]);
  });

  it('without an accepted cover map it records the catch as waiting and changes nothing', async () => {
    const { site, ports } = makeSite();
    site.maps.abs_1 = null;
    const issue = addIssue(site);
    const out = await handleJiraEvent(ports, mentionEvent(issue, [ALANA]));
    const ev = out.status === 'caught' ? out.events[0] : null!;
    expect(ev.result).toBe('skipped');
    expect(ev.error).toContain('No cover map');
    expect(site.calls).toEqual([]);
  });
});

describe('live cover: JSM approvals', () => {
  it('adds the deputy to Approvers next to the absent approver, and undo takes the deputy off', async () => {
    const { site, ports } = makeSite();
    const issue = addIssue(site, { id: '20001', key: 'HR-12', projectKey: 'HR', projectName: 'Human Resources', approvers: [ALANA], serviceDesk: true });
    const out = await handleJiraEvent(ports, { eventType: 'avi:jira:created:issue', timestamp: '1797242404000', atlassianId: DARINA, issue: { id: issue.id, key: issue.key } });
    const ev = out.status === 'caught' ? out.events[0] : null!;
    expect(ev.trigger).toBe('approval');
    expect(ev.topic).toBe('approvals:HR');
    expect(ev.cover).toBe(ADA);
    expect(issue.approvers).toEqual([ALANA, ADA]);
    expect(textOf(issue.comments[0].body)).toContain('@Ada Isadora covers HR approvals for Alana and is now an approver on this request.');
    // The follow-up update made by Locum itself is not caught again.
    const follow = await handleJiraEvent(ports, { eventType: 'avi:jira:updated:issue', timestamp: '1797242405000', atlassianId: APP, selfGenerated: true, issue: { id: issue.id }, changelog: { items: [{ field: 'Approvers', from: `[${ALANA}]`, to: `[${ALANA}, ${ADA}]` }] } });
    expect(follow.status).toBe('ignored');
    await undoEvent(ports, ev.id, DARINA);
    expect(issue.approvers).toEqual([ALANA]);
  });

  it('ignores created issues that wait on nobody who is out', async () => {
    const { site, ports } = makeSite();
    const issue = addIssue(site, { approvers: [MITCH], serviceDesk: true });
    expect((await handleJiraEvent(ports, { eventType: 'avi:jira:created:issue', timestamp: '1', issue: { id: issue.id } })).status).toBe('ignored');
  });
});

describe('live cover: Confluence', () => {
  it('reads the mention from the comment body, replies under it once, and ignores its own reply', async () => {
    const { site, ports } = makeSite();
    site.pages['300'] = { id: '300', title: 'Q1 ops plan', spaceKey: 'OPS', authorId: DARINA, version: 1, storage: '<p>plan</p>' };
    site.ccomments['400'] = { id: '400', pageId: '300', location: 'footer', authorId: DARINA, storage: `<p>Can you confirm? <ac:link><ri:user ri:account-id="${ALANA}" /></ac:link></p>` };
    const event = { eventType: 'avi:confluence:created:comment', eventCreatedDate: '2026-12-14T10:00:02.000Z', atlassianId: DARINA, content: { id: '400', type: 'comment', extensions: { location: 'footer' }, container: { id: '300' } } };
    const out = await handleConfluenceEvent(ports, event);
    const ev = out.status === 'caught' ? out.events[0] : null!;
    expect(ev.trigger).toBe('confluence-comment-mention');
    expect(ev.topic).toBe('space:OPS');
    expect(ev.cover).toBe(ADA);
    expect(ev.latencyMs).toBe(3000);
    expect(site.calls).toEqual(['creply 400']);
    const replyId = Object.keys(site.ccomments).find((k) => k !== '400')!;
    expect(site.ccomments[replyId].storage).toContain(`ri:account-id="${ADA}"`);
    expect(site.ccomments[replyId].storage).not.toContain(`ri:account-id="${ALANA}"`);
    // Confluence marks the app's own reply selfGenerated: false; the author check drops it.
    const own = await handleConfluenceEvent(ports, { eventType: 'avi:confluence:created:comment', eventCreatedDate: '2026-12-14T10:00:06Z', selfGenerated: false, content: { id: replyId, type: 'comment', extensions: { location: 'footer' } } });
    expect(own.status).toBe('ignored');
    // An edit of the same comment does not catch the same mention again.
    const edit = await handleConfluenceEvent(ports, { ...event, eventType: 'avi:confluence:updated:comment', eventCreatedDate: '2026-12-14T10:01:00Z' });
    expect(edit.status).toBe('duplicate');
    expect(site.calls).toEqual(['creply 400']);
  });

  it('on a page edit only new mentions count', async () => {
    const { site, ports } = makeSite();
    const m = `<ac:link><ri:user ri:account-id="${ALANA}" /></ac:link>`;
    site.pages['301'] = { id: '301', title: 'Runbook', spaceKey: 'OPS', authorId: DARINA, version: 3, storage: `<p>${m} owns this</p>`, previous: `<p>${m} owns it</p>` };
    const event = { eventType: 'avi:confluence:updated:page', eventCreatedDate: '2026-12-14T10:00:02Z', atlassianId: DARINA, content: { id: '301', type: 'page' } };
    expect((await handleConfluenceEvent(ports, event)).status).toBe('ignored');
    site.pages['301'].previous = '<p>nobody yet</p>';
    const out = await handleConfluenceEvent(ports, { ...event, eventCreatedDate: '2026-12-14T10:00:09Z' });
    expect(out.status).toBe('caught');
    expect(site.calls).toEqual(['creply 301']);
  });
});

describe('reply wording', () => {
  it('matches DESIGN with first names instead of pronouns', () => {
    const base = { absentName: 'Anna Lindqvist', backOn: 'Wed 6 Jan', topicName: 'Refunds', item: 'issue' as const, cover: { accountId: 'b', name: 'Ben Okafor' } };
    expect(replyText({ ...base, did: 'assigned' })).toBe('Anna is out of office and back on Wed 6 Jan.\n@Ben Okafor covers Refunds for Anna, so this issue is now assigned to Ben.');
    expect(replyText({ ...base, topicName: 'Charges API', item: 'mention', did: 'watching' })).toContain('and is now watching this issue, so your question has reached Ben.');
    expect(replyText({ ...base, item: 'request', did: 'approver' })).toContain('is now an approver on this request.');
    const t = replyText({ ...base, did: 'gap', cover: undefined });
    expect(t).toContain('Nobody else can take Refunds right now');
    expect(t).not.toMatch(/—|–| - /);
  });
});
