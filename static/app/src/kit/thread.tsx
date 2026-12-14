// The reply Locum posts in the thread, and how it looks inside Jira or Confluence (design/kit/kit.js replyLines, threadReply).
// Plain text, one per thread per absence, by the app user Locum; the author line is the signature.
import { Avatar } from './primitives';
import { appIconUrl } from './brand';
import type { PersonView } from './types';
import type { Pronoun } from './slip';

const P = {
  she: { subj: 'she', obj: 'her', has: 'she has', is: 'she is' },
  he: { subj: 'he', obj: 'him', has: 'he has', is: 'he is' },
  they: { subj: 'they', obj: 'them', has: 'they have', is: 'they are' },
} as const;

export type ReplyDid = 'assigned' | 'watcher' | 'approver' | 'held';

export interface ReplyInput {
  absentShort: string; // «Anna»
  back: string; // «Wed 6 Jan»
  did: ReplyDid;
  coverName?: string; // «Ben Okafor»
  topicName: string; // «Refunds»
  /** For approvals: what the deputy approves, «refunds». */
  approves?: string;
  /** For held items: the colleague who can still help, and their topic. */
  fallback?: { name: string; topicName: string };
  absentPronoun?: Pronoun;
  coverPronoun?: Pronoun;
}

/** DESIGN's reply wording: first who is out and when they are back, then what happened to this item. */
export function replyLines(r: ReplyInput): [string, string] {
  const a = P[r.absentPronoun ?? 'they'];
  const c = P[r.coverPronoun ?? 'they'];
  const first = `${r.absentShort} is out of office and back on ${r.back}.`;
  switch (r.did) {
    case 'assigned':
      return [first, `${r.coverName} covers ${r.topicName} for ${a.obj}, so this issue is now assigned to ${c.obj}.`];
    case 'watcher':
      return [first, `${r.coverName} covers ${r.topicName} for ${a.obj} and is now watching this issue, so your question has reached ${c.obj}.`];
    case 'approver':
      return [first, `${r.coverName} approves ${r.approves ?? r.topicName.toLowerCase()} for ${a.obj} while ${a.is} away and is now the approver on this request.`];
    default: {
      const only = `Only ${a.has} worked on ${r.topicName}, so this waits for ${a.obj}.`;
      return [first, r.fallback ? `${only} If it can’t wait, ${r.fallback.name} covers ${r.fallback.topicName} and can help.` : only];
    }
  }
}

export interface ThreadReplyProps {
  /** Who wrote the message Locum answered. */
  author: PersonView;
  time: string;
  /** What they did: mentioned the absent person, assigned to them, or asked them to approve. */
  kind: 'mention' | 'assigned' | 'approval';
  absentName: string;
  /** For a mention: the text after the @mention. */
  text?: string;
  reply: string[];
  where?: 'Jira' | 'Confluence';
  replyTime?: string;
}

export function ThreadReply({ author, time, kind, absentName, text, reply, where = 'Jira', replyTime }: ThreadReplyProps) {
  return (
    <article className="lc-thread" aria-label={`Comment by Locum in ${where}`}>
      <div className="lc-thread__prev">
        <Avatar person={author} size={24} />
        <div>
          <div className="lc-small">
            <b>{author.name}</b> <span className="lc-quiet">{time}</span>
          </div>
          <p className="lc-small" style={{ margin: '2px 0 0' }}>
            {kind === 'approval' ? (
              <>Requested approval from <b>{absentName}</b>.</>
            ) : kind === 'assigned' ? (
              <>Assigned this issue to <b>{absentName}</b>.</>
            ) : (
              <><span className="lc-thread__mention">@{absentName}</span> {text}</>
            )}
          </p>
        </div>
      </div>
      <div className="lc-thread__reply">
        <img src={appIconUrl} alt="" width={24} height={24} />
        <div>
          <div className="lc-small">
            <b>Locum</b> <span className="lc-quiet">{replyTime ?? `${time}, a few seconds later`}</span>
          </div>
          {reply.map((l) => (
            <p key={l} className="lc-small" style={{ margin: '4px 0 0' }}>
              {l}
            </p>
          ))}
        </div>
      </div>
    </article>
  );
}
