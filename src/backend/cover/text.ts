// The reply Locum posts in a thread while someone is out. Wording from DESIGN («Reply in the thread»):
// two lines, plain, signed by the app user, no links, no emoji, no dashes. The cover is an @mention so the
// reply itself reaches them; the absent person is never mentioned (that would be a new catch).
// Real people have no gender on record, so where DESIGN's mock says «her/him» the reply repeats first names.

export type ReplyDid =
  | 'assigned' // the item is now assigned to the cover
  | 'watching' // the cover now watches the issue (mention, or assignment passed as «watch»)
  | 'approver' // the cover is now an approver on the request
  | 'notified' // reply only: the @mention in the reply is what reaches the cover
  | 'held' // the cover map keeps this topic for the absent person
  | 'gap'; // nobody can take this topic on this day

export type ReplyItem = 'issue' | 'mention' | 'request' | 'page';

export interface ReplyInput {
  absentName: string; // display name of the absent person
  backOn: string; // «Wed 6 Jan»
  topicName: string;
  did: ReplyDid;
  item: ReplyItem;
  cover?: { accountId: string; name: string }; // the colleague; absent for held/gap
  help?: { accountId: string; name: string; topicName?: string }; // for held/gap: someone who can help if it can't wait
}

/** A run of the second line: plain text or a mention of a person. */
export type Part = { text: string } | { mention: { accountId: string; name: string } };

export const firstName = (name: string) => (name || '').trim().split(/\s+/)[0] || name;

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** «Back on» = the first weekday after the last day out (`to` is the last day out). */
export function backOnDate(to: string): string {
  const d = new Date(`${to}T12:00:00Z`);
  do d.setUTCDate(d.getUTCDate() + 1);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

export function dayLabel(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  return `${DAY[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
}

/** The two lines, as runs (first line is plain). */
export function replyParts(r: ReplyInput): { first: string; second: Part[] } {
  const a = firstName(r.absentName);
  const first = `${a} is out of office and back on ${r.backOn}.`;
  const c = r.cover;
  const cf = c ? firstName(c.name) : '';
  const lead: Part[] = c ? [{ mention: c }, { text: ` covers ${r.topicName} for ${a}` }] : [];
  let second: Part[];
  switch (r.did) {
    case 'assigned':
      second = [...lead, { text: `, so this issue is now assigned to ${cf}.` }];
      break;
    case 'watching':
      second = [...lead, { text: r.item === 'mention' ? ` and is now watching this issue, so your question has reached ${cf}.` : ` and is now watching this issue, so it has reached ${cf}.` }];
      break;
    case 'approver':
      second = [...lead, { text: ' and is now an approver on this request.' }];
      break;
    case 'notified':
      second = [
        ...lead,
        {
          text:
            r.item === 'mention' || r.item === 'page'
              ? `, so your question has reached ${cf}.`
              : r.item === 'request'
                ? ` and can help with this request while ${a} is away.`
                : ` and can pick this up while ${a} is away.`,
        },
      ];
      break;
    case 'held':
      second = [{ text: `Only ${a} has worked on ${r.topicName}, so this waits until ${a} is back.` }, ...helpParts(r)];
      break;
    case 'gap':
    default:
      second = [{ text: `Nobody else can take ${r.topicName} right now, so this waits until ${a} is back.` }, ...helpParts(r)];
  }
  return { first, second: merge(second) };
}

function helpParts(r: ReplyInput): Part[] {
  if (!r.help) return [];
  return [{ text: ' If it can’t wait, ' }, { mention: r.help }, { text: r.help.topicName ? ` covers ${r.help.topicName} and can help.` : ' can help.' }];
}

function merge(parts: Part[]): Part[] {
  const out: Part[] = [];
  for (const p of parts) {
    const last = out[out.length - 1];
    if ('text' in p && last && 'text' in last) last.text += p.text;
    else out.push('text' in p ? { text: p.text } : p);
  }
  return out;
}

/** Plain text of the reply (for the slip «In the thread» and tests). */
export function replyText(r: ReplyInput): string {
  const { first, second } = replyParts(r);
  return `${first}\n${second.map((p) => ('text' in p ? p.text : `@${p.mention.name}`)).join('')}`;
}

/** Jira comment body (ADF). */
export function replyAdf(r: ReplyInput) {
  const { first, second } = replyParts(r);
  return {
    type: 'doc',
    version: 1,
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: first }] },
      {
        type: 'paragraph',
        content: second.map((p) => ('text' in p ? { type: 'text', text: p.text } : { type: 'mention', attrs: { id: p.mention.accountId, text: `@${p.mention.name}` } })),
      },
    ],
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Confluence comment body (storage format). Same text as Jira. */
export function replyStorage(r: ReplyInput): string {
  const { first, second } = replyParts(r);
  const runs = second.map((p) => ('text' in p ? esc(p.text) : `<ac:link><ri:user ri:account-id="${esc(p.mention.accountId)}" /></ac:link>`)).join('');
  return `<p>${esc(first)}</p><p>${runs}</p>`;
}
