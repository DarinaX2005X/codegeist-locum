// Pure reading of Forge product events: what arrived, for whom, and the derived event key.
// Payload facts from the live probes (PROBES.md «Live results»): no event id exists; Jira `timestamp` is a
// string of epoch ms, Confluence `eventCreatedDate` is ISO; on issue create the assignee is in
// `issue.fields.assignee` (no changelog); mention events carry `mentionedAccountIds`; Confluence events carry
// no mentions, so the body is read later; Confluence marks the app's own comments `selfGenerated: false`.
import type { CoverTrigger } from '../../shared/types';

export interface JiraLead {
  product: 'jira';
  eventKey: string; // eventType:issueId:commentId:timestamp
  eventAt: number;
  actor?: string;
  selfGenerated: boolean;
  issueId: string;
  issueKey?: string;
  commentId?: string;
  trigger: CoverTrigger | 'approval?'; // 'approval?' = created/updated issue that may put an approval on someone
  addressed: string[]; // accountIds the item is addressed to (empty for 'approval?' until the issue is read)
  comment?: { id: string; author?: string; text?: string };
}

export interface ConfluenceLead {
  product: 'confluence';
  eventKey: string;
  eventAt: number;
  actor?: string;
  selfGenerated: boolean;
  contentId: string;
  kind: 'comment' | 'page';
  location?: 'footer' | 'inline';
  containerId?: string; // the page a comment is on
  updated: boolean;
}

export function eventTime(raw: unknown, fallback: number): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = typeof raw === 'number' ? raw : /^\d+$/.test(String(raw)) ? Number(raw) : Date.parse(String(raw));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const ids = (xs: unknown): string[] => (Array.isArray(xs) ? xs.map((x) => (typeof x === 'string' ? x : (x as any)?.accountId)).filter((x): x is string => !!x) : []);

/** Account ids inside a changelog value like "[id1, id2]" or "id1,id2". */
export function idsInChangelogValue(v: unknown): string[] {
  if (!v) return [];
  return String(v)
    .replace(/[[\]]/g, '')
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function readJira(event: any, receivedAt: number): JiraLead | null {
  const type: string = event?.eventType || '';
  const issue = event?.issue;
  if (!issue?.id) return null;
  const eventAt = eventTime(event.timestamp, receivedAt);
  const commentId = event.comment?.id ? String(event.comment.id) : undefined;
  const base = {
    product: 'jira' as const,
    eventKey: [type, issue.id, commentId || '', String(event.timestamp ?? eventAt)].join(':'),
    eventAt,
    actor: event.atlassianId || event.user?.accountId || event.comment?.author?.accountId,
    selfGenerated: event.selfGenerated === true,
    issueId: String(issue.id),
    issueKey: issue.key,
    commentId,
  };
  if (type === 'avi:jira:assigned:issue') {
    const items: any[] = Array.isArray(event.changelog?.items) ? event.changelog.items : [];
    const fromLog = items.find((x) => x.field === 'assignee' || x.fieldId === 'assignee');
    const to = fromLog ? fromLog.to : event.changelog?.to ?? issue.fields?.assignee?.accountId;
    return { ...base, trigger: 'assigned', addressed: to ? [String(to)] : [] };
  }
  if (type === 'avi:jira:mentioned:issue') return { ...base, trigger: 'mentioned-issue', addressed: ids(event.mentionedAccountIds) };
  if (type === 'avi:jira:mentioned:comment') {
    return {
      ...base,
      trigger: 'mentioned-comment',
      addressed: ids(event.mentionedAccountIds),
      comment: { id: String(event.comment?.id || ''), author: event.comment?.author?.accountId, text: typeof event.comment?.body === 'string' ? event.comment.body : undefined },
    };
  }
  if (type === 'avi:jira:created:issue') return { ...base, trigger: 'approval?', addressed: [] };
  if (type === 'avi:jira:updated:issue') {
    const items: any[] = Array.isArray(event.changelog?.items) ? event.changelog.items : [];
    const approvers = items.filter((x) => /approver/i.test(String(x.field || '')));
    if (!approvers.length) return null;
    const added = new Set<string>();
    for (const x of approvers) {
      const before = new Set(idsInChangelogValue(x.from));
      for (const id of idsInChangelogValue(x.to)) if (!before.has(id)) added.add(id);
    }
    if (!added.size) return null;
    return { ...base, trigger: 'approval?', addressed: [...added] };
  }
  return null;
}

export function readConfluence(event: any, receivedAt: number): ConfluenceLead | null {
  const type: string = event?.eventType || '';
  const content = event?.content;
  if (!content?.id) return null;
  const kind = /:comment$/.test(type) ? 'comment' : /:page$/.test(type) ? 'page' : null;
  if (!kind) return null;
  const eventAt = eventTime(event.eventCreatedDate ?? event.timestamp, receivedAt);
  const loc = content.extensions?.location;
  return {
    product: 'confluence',
    eventKey: [type, content.id, '', String(event.eventCreatedDate ?? event.timestamp ?? eventAt)].join(':'),
    eventAt,
    actor: event.atlassianId || event.user?.accountId,
    selfGenerated: event.selfGenerated === true,
    contentId: String(content.id),
    kind,
    location: loc === 'inline' ? 'inline' : loc === 'footer' ? 'footer' : undefined,
    containerId: content.container?.id ? String(content.container.id) : undefined,
    updated: /:updated:/.test(type),
  };
}

const ACCOUNT_IN_STORAGE = /ri:account-id="([^"]+)"/g;

/** People mentioned in a Confluence storage body. */
export function mentionsInStorage(storage: string): string[] {
  return [...new Set([...String(storage || '').matchAll(ACCOUNT_IN_STORAGE)].map((m) => m[1]))];
}

/** Plain text excerpt of a storage body or ADF document. */
export function excerptOf(body: unknown, max = 200): string {
  let text = '';
  if (typeof body === 'string') text = body.replace(/<ri:user[^>]*\/>/g, '@someone').replace(/<[^>]+>/g, ' ');
  else if (body && typeof body === 'object') {
    const walk = (n: any) => {
      if (!n) return;
      if (n.type === 'text' && n.text) text += n.text;
      else if (n.type === 'mention') text += n.attrs?.text || '@someone';
      if (Array.isArray(n.content)) {
        for (const c of n.content) walk(c);
        if (n.type === 'paragraph') text += ' ';
      }
    };
    walk(body);
  }
  text = text.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
