// The live cover pipeline: an event for someone who is out → topic → cover → acts by policy → one reply per
// thread per absence → a CoverEvent with latency and each act's before/after (for undo).
// Rules: an event (derived key) acts once; the app's own activity is never caught; nothing outside the
// absence's accepted policy is changed; an act that fails is recorded with a readable cause.
import type { Absence, CoverAction, CoverEvent, CoverTrigger, HandoffNote, ItemRef, TopicRef } from '../../shared/types';
import { excerptOf, mentionsInStorage, readConfluence, readJira, type ConfluenceLead, type JiraLead } from './classify';
import type { IssueFacts, Ports } from './ports';
import { resolveCover, topicsOf, type ItemTopics } from './resolve';
import { backOnDate, dayLabel, replyAdf, replyStorage, replyText, type ReplyDid, type ReplyItem } from './text';

export type Outcome =
  | { status: 'ignored'; why: string }
  | { status: 'duplicate'; id: string }
  | { status: 'caught'; events: CoverEvent[] };

const errText = (e: unknown) => String((e as Error)?.message || e).slice(0, 240);

/** What one catch is about, whatever product it came from. */
interface Caught {
  id: string;
  trigger: CoverTrigger;
  replyItem: ReplyItem;
  eventAt: number;
  receivedAt: number;
  ref: ItemRef;
  threadRef: ItemRef;
  url: string;
  title: string;
  excerpt?: string;
  actor?: string;
  topics: ItemTopics;
  plainTopicName: string; // used when the item matches no topic of the map (project or space name)
  jira?: { issue: IssueFacts };
  confluence?: { pageId: string; parentCommentId?: string; location: 'footer' | 'inline' };
  extraClaim?: string; // content-level dedupe (Confluence edits must not catch the same mention again)
}

async function isOwnActivity(p: Ports, actor: string | undefined, selfGenerated: boolean): Promise<boolean> {
  const apps = await p.appAccounts();
  if (actor && apps.includes(actor)) return true;
  // An impersonated human action is also selfGenerated, but its actor is that human: it is caught.
  return selfGenerated && !actor;
}

function awayIndex(absences: Absence[]): Map<string, Absence> {
  const m = new Map<string, Absence>();
  for (const a of absences) if (!m.has(a.accountId)) m.set(a.accountId, a);
  return m;
}

// ---------- Jira ----------

export async function handleJiraEvent(p: Ports, event: any): Promise<Outcome> {
  const receivedAt = p.now();
  const lead = readJira(event, receivedAt);
  if (!lead) return { status: 'ignored', why: 'not a cover event' };
  if (await isOwnActivity(p, lead.actor, lead.selfGenerated)) return { status: 'ignored', why: 'Locum’s own activity' };
  if (lead.trigger !== 'approval?' && !lead.addressed.length) return { status: 'ignored', why: 'addressed to nobody' };
  const away = awayIndex(await p.absencesToday());
  if (!away.size) return { status: 'ignored', why: 'nobody is out today' };
  if (lead.trigger !== 'approval?' && !lead.addressed.some((a) => away.has(a))) return { status: 'ignored', why: 'not addressed to anyone out' };
  if (lead.trigger === 'approval?' && lead.addressed.length && !lead.addressed.some((a) => away.has(a))) return { status: 'ignored', why: 'approval not waiting on anyone out' };

  const issue = await p.jira.issue(lead.issueId);
  let addressed = lead.addressed;
  let trigger: CoverTrigger;
  if (lead.trigger === 'approval?') {
    if (!issue.approversField || !issue.serviceDesk) return { status: 'ignored', why: 'no approvals on this issue' };
    addressed = (addressed.length ? addressed : issue.approvers).filter((a) => issue.approvers.includes(a));
    trigger = 'approval';
  } else trigger = lead.trigger;
  if (trigger === 'assigned' && issue.assignee && !addressed.includes(issue.assignee)) {
    return { status: 'ignored', why: 'already assigned to someone else' };
  }

  const events: CoverEvent[] = [];
  let duplicate = '';
  for (const absent of addressed) {
    const absence = away.get(absent);
    if (!absence) continue;
    const c = jiraCaught(lead, trigger, issue, receivedAt, absent);
    const ev = await catchOne(p, c, absence, away);
    if (ev) events.push(ev);
    else duplicate = c.id;
  }
  if (!events.length) return duplicate ? { status: 'duplicate', id: duplicate } : { status: 'ignored', why: 'not addressed to anyone out' };
  return { status: 'caught', events };
}

function jiraCaught(lead: JiraLead, trigger: CoverTrigger, issue: IssueFacts, receivedAt: number, absent: string): Caught {
  const ref: ItemRef = lead.commentId ? `jira:comment:${issue.id}:${lead.commentId}` : `jira:issue:${issue.id}`;
  return {
    id: `${lead.eventKey}|${absent}`,
    trigger,
    replyItem: trigger === 'approval' ? 'request' : trigger === 'assigned' ? 'issue' : 'mention',
    eventAt: lead.eventAt,
    receivedAt,
    ref,
    threadRef: `jira:issue:${issue.id}`,
    url: lead.commentId ? `${issue.url}?focusedCommentId=${lead.commentId}` : issue.url,
    title: `${issue.key} ${issue.title}`.trim(),
    excerpt: lead.comment?.text ? excerptOf(lead.comment.text) : undefined,
    actor: lead.actor,
    topics: trigger === 'approval' ? { approvalProject: issue.projectKey, components: [], labels: [] } : { projectKey: issue.projectKey, components: issue.components, labels: issue.labels },
    plainTopicName: trigger === 'approval' ? `${issue.projectName} approvals` : issue.projectName,
    jira: { issue },
  };
}

// ---------- Confluence ----------

export async function handleConfluenceEvent(p: Ports, event: any): Promise<Outcome> {
  const receivedAt = p.now();
  const lead = readConfluence(event, receivedAt);
  if (!lead) return { status: 'ignored', why: 'not a cover event' };
  if (await isOwnActivity(p, lead.actor, lead.selfGenerated)) return { status: 'ignored', why: 'Locum’s own activity' };
  const away = awayIndex(await p.absencesToday());
  if (!away.size) return { status: 'ignored', why: 'nobody is out today' };
  const apps = await p.appAccounts();

  const caught: { c: Caught; absent: string }[] = [];
  if (lead.kind === 'comment') {
    const cm = await p.confluence.comment(lead.contentId, lead.location);
    // Confluence reports the app's own replies as selfGenerated: false, so the author decides.
    if (cm.authorId && apps.includes(cm.authorId)) return { status: 'ignored', why: 'Locum’s own reply' };
    const mentioned = mentionsInStorage(cm.storage).filter((a) => away.has(a));
    if (!mentioned.length) return { status: 'ignored', why: 'not addressed to anyone out' };
    const page = await p.confluence.page(cm.pageId, false);
    const root = cm.parentCommentId || cm.id;
    for (const absent of mentioned) {
      caught.push({
        absent,
        c: {
          id: `${lead.eventKey}|${absent}`,
          trigger: 'confluence-comment-mention',
          replyItem: 'mention',
          eventAt: lead.eventAt,
          receivedAt,
          ref: `confluence:comment:${cm.id}`,
          threadRef: `confluence:comment:${root}`,
          url: cm.url || page.url,
          title: page.title,
          excerpt: excerptOf(cm.storage),
          actor: lead.actor || cm.authorId,
          topics: { spaceKey: page.spaceKey, components: [], labels: [] },
          plainTopicName: page.spaceName || page.spaceKey || 'this space',
          confluence: { pageId: page.id, parentCommentId: cm.id, location: cm.location },
          extraClaim: `cmention:${away.get(absent)!.id}:${cm.id}`,
        },
      });
    }
  } else {
    const page = await p.confluence.page(lead.contentId, true);
    if (page.authorId && apps.includes(page.authorId)) return { status: 'ignored', why: 'Locum’s own edit' };
    const before = new Set(lead.updated && page.previousStorage !== undefined ? mentionsInStorage(page.previousStorage) : []);
    const mentioned = mentionsInStorage(page.storage || '').filter((a) => away.has(a) && !before.has(a));
    if (!mentioned.length) return { status: 'ignored', why: 'no new mention of anyone out' };
    for (const absent of mentioned) {
      caught.push({
        absent,
        c: {
          id: `${lead.eventKey}|${absent}`,
          trigger: 'confluence-page-mention',
          replyItem: 'page',
          eventAt: lead.eventAt,
          receivedAt,
          ref: `confluence:page:${page.id}`,
          threadRef: `confluence:page:${page.id}`,
          url: page.url,
          title: page.title,
          excerpt: excerptOf(page.storage || ''),
          actor: lead.actor || page.authorId,
          topics: { spaceKey: page.spaceKey, components: [], labels: [] },
          plainTopicName: page.spaceName || page.spaceKey || 'this space',
          confluence: { pageId: page.id, location: 'footer' },
          extraClaim: `pmention:${away.get(absent)!.id}:${page.id}`,
        },
      });
    }
  }

  const events: CoverEvent[] = [];
  let duplicate = '';
  for (const { c, absent } of caught) {
    const ev = await catchOne(p, c, away.get(absent)!, away);
    if (ev) events.push(ev);
    else duplicate = c.id;
  }
  if (!events.length) return { status: 'duplicate', id: duplicate };
  return { status: 'caught', events };
}

// ---------- One catch ----------

type Pass = 'assign' | 'watch' | 'add-approver' | 'none';

function passFor(c: Caught, absence: Absence): Pass {
  const pol = absence.policy;
  if (!pol || pol.mode === 'reply-only' || !c.jira) return 'none'; // Confluence: the @mention in the reply is the pass
  if (c.trigger === 'assigned') return pol.pass?.assignment === 'watch' ? 'watch' : 'assign';
  if (c.trigger === 'approval') return pol.pass?.approval === 'none' ? 'none' : 'add-approver';
  return pol.pass?.mention === 'none' ? 'none' : 'watch';
}

/** Acts once for one (event, absent person). Returns null when this event was already handled. */
export async function catchOne(p: Ports, c: Caught, absence: Absence, away: Map<string, Absence>): Promise<CoverEvent | null> {
  if (p.canReadSource && !await p.canReadSource(absence.accountId, c.ref)) return null;
  if (!(await p.claim(`event:${c.id}`))) return null;
  if (c.extraClaim && !(await p.claim(c.extraClaim))) return null;

  const today = p.today();
  const ev: CoverEvent = {
    id: c.id,
    absenceId: absence.id,
    absent: absence.accountId,
    eventAt: new Date(c.eventAt).toISOString(),
    receivedAt: new Date(c.receivedAt).toISOString(),
    latencyMs: 0,
    trigger: c.trigger,
    source: { ref: c.ref, threadRef: c.threadRef, url: c.url, title: c.title, actor: c.actor, excerpt: c.excerpt },
    topic: (topicsOf(c.topics)[0] || 'other') as TopicRef,
    cover: null,
    actions: [],
    result: 'skipped',
  };

  let answeredAt: number | undefined;
  try {
    const [map, absentName] = await Promise.all([p.coverMap(absence.id), p.userName(absence.accountId)]);
    if (!map) {
      ev.error = 'No cover map has been accepted for this absence yet, so Locum left it waiting for you.';
      return await finish(p, ev);
    }
    const r = resolveCover(map, c.topics, today);
    ev.topic = r.topic;
    // Work outside every topic is named by its project or space («Facilities»), not «Everything else».
    const topicName = r.topic === 'other' ? c.plainTopicName : r.topicName;
    let cover = r.cover;
    const usable = (who: string | null) => !!who && who !== absence.accountId && !away.has(who);
    if (cover && !usable(cover)) cover = !r.held && usable(map.fallback) ? map.fallback : null;
    ev.cover = cover;

    const backOn = dayLabel(backOnDate(absence.to));
    let did: ReplyDid;
    let coverRef: { accountId: string; name: string } | undefined;

    if (cover && p.canReadSource && !await p.canReadSource(cover, c.ref)) {
      ev.cover = null;
      ev.error = 'Your cover cannot read this item. No changes made.';
      return finish(p, ev);
    }
    if (cover) {
      const pass = passFor(c, absence);
      const [coverName, act] = await Promise.all([p.userName(cover), pass === 'none' ? null : runPass(p, pass, c, cover, absence)]);
      coverRef = { accountId: cover, name: coverName };
      if (act) ev.actions.push(act);
      const passed = act && (act.status === 'ok' || (act.status === 'skipped' && act.detail?.startsWith('already')));
      did = !passed ? 'notified' : pass === 'assign' ? 'assigned' : pass === 'add-approver' ? 'approver' : 'watching';
    } else {
      did = r.held ? 'held' : 'gap';
    }

    ev.actions.push(await postReply(p, c, ev, { absentName, backOn, topicName, did, item: c.replyItem, cover: coverRef }));
    answeredAt = p.now();
    // After the reply, so the thread answers first: the property the cover's issue panel reads.
    if (cover && c.jira && ev.actions.some((a) => a.kind !== 'reply' && a.status === 'ok')) await markIssue(p, c, ev, absence, cover, topicName);
  } catch (e) {
    ev.actions.push({ kind: 'reply', status: 'failed', detail: `Locum could not finish this catch: ${errText(e)}` });
  }
  return finish(p, ev, answeredAt);
}

/** latencyMs: from the event's own time to the moment the thread was answered (or the catch ended). */
async function finish(p: Ports, ev: CoverEvent, answeredAt?: number): Promise<CoverEvent> {
  const failed = ev.actions.filter((a) => a.status === 'failed');
  const passOk = ev.actions.some((a) => a.kind !== 'reply' && a.status === 'ok');
  const replyOk = ev.actions.some((a) => a.kind === 'reply' && a.status === 'ok');
  if (passOk) ev.result = 'routed';
  else if (replyOk) ev.result = 'replied';
  else if (failed.length) ev.result = 'failed';
  else ev.result = 'skipped';
  if (failed.length) ev.error = failed.map((a) => a.detail).filter(Boolean).join(' ');
  ev.latencyMs = Math.max(0, (answeredAt ?? p.now()) - Date.parse(ev.eventAt));
  await p.saveEvent(ev);
  return ev;
}

async function runPass(p: Ports, pass: Exclude<Pass, 'none'>, c: Caught, cover: string, absence: Absence): Promise<CoverAction> {
  const issueId = c.jira!.issue.id;
  const key = c.jira!.issue.key;
  try {
    if (pass === 'assign') {
      const before = await p.jira.assignee(issueId);
      if (before !== absence.accountId) return { kind: 'assign', status: 'skipped', detail: `${key} is no longer assigned to the person who is out`, before, after: before };
      await p.jira.assign(issueId, cover, absence.accountId);
      const after = await p.jira.assignee(issueId);
      if (after !== cover) return { kind: 'assign', status: 'failed', detail: `Jira did not keep the new assignee on ${key}`, before, after };
      return { kind: 'assign', status: 'ok', before, after };
    }
    if (pass === 'watch') {
      if (await p.jira.isWatching(issueId, cover)) return { kind: 'watch', status: 'skipped', detail: 'already watching', before: cover, after: cover };
      await p.jira.addWatcher(issueId, cover);
      if (!await p.jira.isWatching(issueId, cover)) return { kind: 'watch', status: 'failed', detail: 'Jira did not confirm this watcher on ' + key };
      return { kind: 'watch', status: 'ok', before: null, after: cover };
    }
    const field = c.jira!.issue.approversField || (await p.jira.approversField());
    if (!field) return { kind: 'add-approver', status: 'failed', detail: 'This site has no Approvers field Locum can edit' };
    const before = await p.jira.approvers(issueId, field);
    if (before.includes(cover)) return { kind: 'add-approver', status: 'skipped', detail: 'already an approver', before, after: before };
    await p.jira.setApprovers(issueId, field, [...before, cover]);
    const after = await p.jira.approvers(issueId, field);
    if (!after.includes(cover)) return { kind: 'add-approver', status: 'failed', detail: `Jira did not keep the new approver on ${key}`, before, after };
    return { kind: 'add-approver', status: 'ok', before, after };
  } catch (e) {
    const what = pass === 'assign' ? `assign ${key}` : pass === 'watch' ? `add a watcher to ${key}` : `add an approver to ${key}`;
    return { kind: pass, status: 'failed', detail: `Locum could not ${what}: ${errText(e)}` };
  }
}

/** The issue property the cover's panel reads («Caught for you»). Only set when an act went through. */
async function markIssue(p: Ports, c: Caught, ev: CoverEvent, absence: Absence, cover: string, topicName: string) {
  try {
    const note: HandoffNote = {
      coverEventId: ev.id,
      from: absence.accountId,
      to: cover,
      until: absence.to,
      reasonText: `covers ${topicName}`,
      evidence: [],
      context: [],
      openQuestions: [],
      handedAt: ev.receivedAt,
    };
    await p.jira.setHandoff(c.jira!.issue.id, note);
  } catch {
    // The panel is a convenience; the catch itself stands without it.
  }
}

async function postReply(p: Ports, c: Caught, ev: CoverEvent, input: Parameters<typeof replyText>[0]): Promise<CoverAction> {
  const onceKey = `reply:${ev.absenceId}:${c.threadRef}`;
  const text = replyText(input);
  if (!(await p.claim(onceKey))) return { kind: 'reply', status: 'skipped', detail: 'thread already answered', after: text };
  try {
    if (c.jira) {
      const id = await p.jira.postReply(c.jira.issue.id, replyAdf(input), { absenceId: ev.absenceId, eventId: ev.id });
      return { kind: 'reply', status: 'ok', after: text, replyRef: `jira:comment:${c.jira.issue.id}:${id}` };
    }
    const cf = c.confluence!;
    const id = await p.confluence.postReply({ pageId: cf.pageId, parentCommentId: cf.parentCommentId, location: cf.location }, replyStorage(input));
    return { kind: 'reply', status: 'ok', after: text, replyRef: `confluence:comment:${id}`, before: cf.location };
  } catch (e) {
    await p.release(onceKey).catch(() => undefined); // a later catch in this thread may answer
    return { kind: 'reply', status: 'failed', detail: `Locum could not reply in the thread: ${errText(e)}`, after: text };
  }
}

// ---------- Undo ----------

/** Restores what this catch changed (only where nobody changed it since) and deletes its reply. Posts nothing. */
export async function undoEvent(p: Ports, id: string, by: string): Promise<CoverEvent> {
  const ev = await p.getEvent(id);
  if (!ev) throw new Error('not-found');
  if (ev.result === 'undone' || ev.undo?.result === 'ok') return ev;
  const notes: string[] = [];
  let failed = false;
  const issueId = ev.source.threadRef.startsWith('jira:issue:') ? ev.source.threadRef.slice('jira:issue:'.length) : '';
  const name = async (who?: string | null) => (who ? p.userName(who) : 'nobody');

  for (const a of [...ev.actions].reverse()) {
    if (a.status !== 'ok') continue;
    try {
      if (a.kind === 'assign' && issueId) {
        const now = await p.jira.assignee(issueId);
        if (now === a.after) {
          await p.jira.assign(issueId, (a.before as string | null) ?? null, ev.absent);
          if (await p.jira.assignee(issueId) !== a.before) throw new Error('Jira did not restore the previous assignee.');
          notes.push(`${await name(a.after as string)} no longer has it`);
        } else notes.push(`left the assignee as is, it changed since to ${await name(now)}`);
      } else if (a.kind === 'watch' && issueId && a.after) {
        if (await p.jira.isWatching(issueId, a.after as string)) await p.jira.removeWatcher(issueId, a.after as string);
        if (await p.jira.isWatching(issueId, a.after as string)) throw new Error('Jira did not remove the watcher.');
        notes.push(`${await name(a.after as string)} stopped watching`);
      } else if (a.kind === 'add-approver' && issueId) {
        const field = await p.jira.approversField();
        const before = (a.before as string[]) || [];
        const added = ((a.after as string[]) || []).filter((x) => !before.includes(x));
        if (field && added.length) {
          const now = await p.jira.approvers(issueId, field);
          await p.jira.setApprovers(issueId, field, now.filter((x) => !added.includes(x)));
          notes.push(`${(await Promise.all(added.map((x) => name(x)))).join(', ')} no longer approves it`);
        }
      } else if (a.kind === 'reply' && a.replyRef) {
        if (a.replyRef.startsWith('jira:comment:')) {
          const [, , iss, cid] = a.replyRef.split(':');
          await p.jira.deleteComment(iss, cid);
        } else {
          const cid = a.replyRef.slice('confluence:comment:'.length);
          await p.confluence.deleteComment(cid, (a.before as 'footer' | 'inline') || 'footer');
        }
        await p.release(`reply:${ev.absenceId}:${ev.source.threadRef}`).catch(() => undefined);
        notes.unshift('reply deleted');
      }
    } catch (e) {
      failed = true;
      notes.push(`could not undo ${a.kind}: ${errText(e)}`);
    }
  }
  if (issueId) {
    try {
      const note = await p.jira.getHandoff(issueId);
      if (note?.coverEventId === ev.id) await p.jira.setHandoff(issueId, null);
    } catch {
      // the property is a convenience
    }
  }
  ev.undo = { at: new Date(p.now()).toISOString(), by, result: failed ? 'failed' : 'ok', detail: notes.join(', ') || 'nothing to undo' };
  if (!failed) ev.result = 'undone';
  await p.saveEvent(ev);
  return ev;
}
