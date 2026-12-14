// The slip: the product's object. Rose paper with a torn perforated top, field names in the pad's red print,
// values written in ink, its state ticked in printed boxes on the slip itself (design/kit/kit.js slip and
// everything built on it: catchSlip, coverSlip, handoffNote, caughtNote, briefSlip, the mini slips).
import React from 'react';
import { Avatar, Box, Button, Facts, Fact, PersonLine, Person, TextLink, shortName } from './primitives';
import type { BoxView, FactView, PersonView } from './types';
import { cx, vars } from './util';

export type SlipState = '' | 'held' | 'arriving';

/** How the copy refers to the person who is out. Real data has no gender, so «they» unless the screen knows better. */
export type Pronoun = 'she' | 'he' | 'they';
export const PRONOUN: Record<Pronoun, { obj: string; poss: string }> = {
  she: { obj: 'her', poss: 'her' },
  he: { obj: 'him', poss: 'his' },
  they: { obj: 'them', poss: 'their' },
};

export interface SlipProps {
  /** Red print at the top: «Mention in Jira», «Handed to you», «Held for you». */
  kind: string;
  time?: string;
  state?: SlipState;
  fields: [label: string, value: React.ReactNode][];
  ticks?: BoxView[];
  foot?: React.ReactNode;
  className?: string;
}

export function Slip({ kind, time, state, fields, ticks = [], foot, className }: SlipProps) {
  return (
    <article className={cx('lc-slip', className)} data-state={state || undefined}>
      <div className="lc-slip__paper">
        <div className="lc-slip__head">
          <span className="lc-slip__kind">{kind}</span>
          {time && <span className="lc-slip__time">{time}</span>}
        </div>
        <dl className="lc-slip__fields">
          {fields.map(([dt, dd]) => (
            <React.Fragment key={dt}>
              <dt>{dt}</dt>
              <dd>{dd}</dd>
            </React.Fragment>
          ))}
        </dl>
        {ticks.length > 0 && (
          <div className="lc-slip__ticks">
            {ticks.map((b) => (
              <Box key={b.label} {...b} />
            ))}
          </div>
        )}
        {foot && <div className="lc-slip__foot">{foot}</div>}
      </div>
    </article>
  );
}

/** The item line on a slip: quiet key, then the title in ink. */
export function SlipItem({ itemKey, title }: { itemKey: string; title: string }) {
  return (
    <span className="lc-slip__item">
      <span className="lc-slip__key">{itemKey}</span>
      {title}
    </span>
  );
}

/** A quoted line on slip paper (the last decisive comment, the reply in the thread). */
export function SlipQuote({ children, cite, className }: { children: React.ReactNode; cite?: string; className?: string }) {
  return (
    <blockquote className={cx('lc-slip__quote', className)}>
      {children}
      {cite && <cite>{cite}</cite>}
    </blockquote>
  );
}

/** A quiet line in the slip's foot that pushes the actions to the right. */
export function SlipFootNote({ children }: { children: React.ReactNode }) {
  return (
    <span className="lc-small lc-quiet" style={{ marginRight: 'auto' }}>
      {children}
    </span>
  );
}

const factList = (facts: FactView[], onOpen?: (i: number) => void) => (
  <Facts>
    {facts.map((f, i) => (
      <Fact key={i} kind={f.kind} onOpen={onOpen && (() => onOpen(i))}>
        {f.text}
      </Fact>
    ))}
  </Facts>
);

/* ---------- caught and passed on: the switchboard's slip ---------- */

export interface CatchSlipProps {
  /** «New assignment», «Mention in Jira», «Mention in Confluence», «Approval request». */
  label: string;
  time: string; // «11:58»
  ago: string; // «5 min ago»
  item: { key: string; title: string };
  from: string;
  /** The person who is out. */
  absent: PersonView;
  /** Who has it now; null when Locum held it for the absent person. */
  cover: PersonView | null;
  topicName: string;
  /** The reply Locum posted in the thread, line by line. */
  reply: string[];
  /** What Locum did: «Added Marco as a watcher and replied in the thread». */
  did: string;
  facts?: FactView[];
  compact?: boolean;
  state?: '' | 'undone' | 'arriving';
  /** «Undone at 12:06: reply deleted, Ben no longer has it.» */
  undoneText?: string;
  /** «Open PAY-151», «Open page». */
  openLabel: string;
  onOpen?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  undoBusy?: boolean;
  onOpenFact?: (i: number) => void;
}

export function CatchSlip(p: CatchSlipProps) {
  const held = !p.cover;
  const to = held ? (
    <PersonLine person={p.absent}>Held for {shortName(p.absent)}</PersonLine>
  ) : (
    <PersonLine person={p.cover!}>
      <b>{p.cover!.name}</b> <span className="lc-quiet">covers {p.topicName}</span>
    </PersonLine>
  );
  const undone = p.state === 'undone';
  const foot = undone ? (
    <>
      <SlipFootNote>{p.undoneText}</SlipFootNote>
      <Button compact onClick={p.onRedo}>Redo</Button>
    </>
  ) : (
    <>
      <SlipFootNote>{p.did}</SlipFootNote>
      <Button compact variant="quiet" icon="back" onClick={p.onUndo} busy={p.undoBusy}>
        Undo
      </Button>
      <Button compact onClick={p.onOpen}>{p.openLabel}</Button>
    </>
  );
  const fields: SlipProps['fields'] = p.compact
    ? [
        ['Item', <SlipItem itemKey={p.item.key} title={p.item.title} />],
        ['From', p.from],
        [held ? 'Now' : 'Went to', to],
        ['In the thread', <span className="lc-reply-text">{p.reply.join(' ')}</span>],
      ]
    : [
        ['Item', <SlipItem itemKey={p.item.key} title={p.item.title} />],
        ['From', p.from],
        [held ? 'Now' : 'Went to', to],
        ['Why', factList(p.facts ?? [], p.onOpenFact)],
        ['In the thread', <SlipQuote className="lc-reply-quote">{p.reply.join(' ')}</SlipQuote>],
      ];
  return (
    <div className="lc-catch" data-compact={p.compact ? '' : undefined}>
      <Slip kind={p.label} time={`${p.time}, ${p.ago}`} state={undone || held ? 'held' : p.state === 'arriving' ? 'arriving' : ''} fields={fields} foot={foot} />
    </div>
  );
}

/* ---------- waiting for you: no cover can take it ---------- */

export interface WaitingSlipProps {
  label: string;
  time: string;
  item: { key: string; title: string };
  from: string;
  facts: FactView[];
  /** The direct action: «Approve as manager». */
  actionLabel: string;
  onAction?: () => void;
  openLabel: string;
  onOpen?: () => void;
  note?: React.ReactNode;
}

/** design/kit/kit.js coverSlip in its «choose» state: nobody else can take it, so it waits for whoever opened Locum. */
export function WaitingSlip(p: WaitingSlipProps) {
  return (
    <Slip
      kind={p.label}
      time={p.time}
      fields={[
        ['Item', <SlipItem itemKey={p.item.key} title={p.item.title} />],
        ['From', p.from],
        ['Now', <span><b>Waiting for you</b></span>],
        ['Why', <>{factList(p.facts)}{p.note && <div className="lc-small lc-quiet" style={{ marginTop: 6 }}>{p.note}</div>}</>],
      ]}
      foot={
        <>
          <Button compact onClick={p.onOpen}>{p.openLabel}</Button>
          <Button compact variant="primary" onClick={p.onAction}>{p.actionLabel}</Button>
        </>
      }
    />
  );
}

/* ---------- handed to you: the note in the issue after Hand off ---------- */

export interface HandoffNoteProps {
  time: string;
  to: PersonView;
  from: PersonView;
  back: string; // «Wed 6 Jan»
  facts: FactView[];
  due?: string; // «Wed 16 Dec»
  readFirst?: { title: string; href?: string }[];
  lastDecision?: { text: string; cite: string };
  openQuestion?: string;
  /** false while the transfer is not read back yet. */
  checked?: boolean;
  done?: boolean;
  needsOwner?: boolean;
  onOpen?: () => void;
  pronoun?: Pronoun;
}

export function HandoffNote(p: HandoffNoteProps) {
  const owner = shortName(p.from);
  const fields: SlipProps['fields'] = [
    ['For', <Person person={p.to} size={24} />],
    ['From', <span className="lc-person"><Avatar person={p.from} size={24} /><span>{p.from.name}, <span className="lc-quiet">back on {p.back}</span></span></span>],
    ['Why you', factList(p.facts)],
  ];
  if (p.due) fields.push(['Due', <b>{p.due}</b>]);
  if (p.readFirst?.length) fields.push(['Read first', <span style={{ display: 'grid', gap: 4 }}>{p.readFirst.map((r) => <TextLink key={r.title} href={r.href}>{r.title}</TextLink>)}</span>]);
  if (p.lastDecision) fields.push(['Last decision', <SlipQuote cite={p.lastDecision.cite}>{p.lastDecision.text}</SlipQuote>]);
  if (p.openQuestion) fields.push(['Open question', p.openQuestion]);
  return (
    <Slip
      kind="Handed to you"
      time={p.time}
      fields={fields}
      ticks={[
        { label: 'Handed off and checked', on: p.checked !== false, tone: 'checked' },
        { label: 'Done', on: !!p.done },
        { label: `Needs ${owner}`, on: !!p.needsOwner },
      ]}
      foot={
        <>
          <SlipFootNote>When {owner} is back, Locum asks you both whether it goes back to {PRONOUN[p.pronoun ?? 'they'].obj}.</SlipFootNote>
          <Button compact onClick={p.onOpen}>Open in Locum</Button>
        </>
      }
    />
  );
}

/* ---------- caught for you: the cover's view in the issue panel ---------- */

export interface CaughtNoteProps {
  time: string;
  cover: PersonView;
  absent: PersonView;
  topicName: string;
  arrivedAs: React.ReactNode;
  facts: FactView[];
  lastWord?: { text: string; cite: string };
  back: string;
  seen?: boolean;
  answered?: boolean;
  needsAbsent?: boolean;
  onSendElsewhere?: () => void;
  onOpen?: () => void;
  pronoun?: Pronoun;
}

export function CaughtNote(p: CaughtNoteProps) {
  const a = shortName(p.absent);
  const fields: SlipProps['fields'] = [
    ['For', <PersonLine person={p.cover}><b>{p.cover.name}</b>, <span className="lc-quiet">covering {p.topicName} for {a}</span></PersonLine>],
    ['Arrived as', p.arrivedAs],
    ['Why you', factList(p.facts)],
  ];
  if (p.lastWord) fields.push([`${a}’s last word`, <SlipQuote cite={p.lastWord.cite}>{p.lastWord.text}</SlipQuote>]);
  fields.push(['Until', `${a} is back on ${p.back}. Your answer goes on ${PRONOUN[p.pronoun ?? 'they'].poss} pad.`]);
  return (
    <Slip
      kind="Caught for you"
      time={p.time}
      fields={fields}
      ticks={[
        { label: 'Seen', on: p.seen !== false, tone: 'checked' },
        { label: 'Answered', on: !!p.answered },
        { label: `Needs ${a}`, on: !!p.needsAbsent },
      ]}
      foot={
        <>
          <Button compact variant="quiet" onClick={p.onSendElsewhere}>Send to someone else</Button>
          <Button compact onClick={p.onOpen}>Open in Locum</Button>
        </>
      }
    />
  );
}

/* ---------- returned: one slip per item on the pad «While you were out» ---------- */

export interface BriefSlipProps {
  item: { key: string; title: string };
  /** Who had it while the person was away; null when it stayed with them. */
  who: PersonView | null;
  /** How it got there. */
  via: 'handed' | 'caught' | 'held' | 'kept';
  status: 'done' | 'progress' | 'untouched';
  needsYou?: boolean;
  what: string;
  comments?: number;
  onOpen?: () => void;
  onReadThread?: () => void;
  onLeave?: () => void;
  onTakeBack?: () => void;
  /** Taking back is running for this slip. */
  busy?: boolean;
}

export function BriefSlip(p: BriefSlipProps) {
  const self = !p.who;
  const short = p.who ? shortName(p.who) : '';
  const kind = self ? (p.via === 'held' ? 'Held for you' : 'Kept for you') : p.via === 'caught' ? `Arrived while away, went to ${short}` : `Handed to ${short}`;
  const foot = self ? (
    <Button compact variant="primary" onClick={p.onOpen}>Open it</Button>
  ) : p.status === 'done' ? (
    <>
      <SlipFootNote>{p.comments ?? 0} comments while you were away</SlipFootNote>
      <Button compact onClick={p.onReadThread}>Read the thread</Button>
    </>
  ) : (
    <>
      <Button compact variant="quiet" onClick={p.onLeave}>Leave with {short}</Button>
      <Button compact variant="primary" onClick={p.onTakeBack} busy={p.busy}>{p.busy ? 'Taking it back…' : 'Take it back'}</Button>
    </>
  );
  return (
    <Slip
      kind={kind}
      state={self ? 'held' : ''}
      fields={[
        ['Item', <SlipItem itemKey={p.item.key} title={p.item.title} />],
        ['Who had it', self ? 'Stayed with you' : <Person person={p.who!} size={24} />],
        ['What happened', p.what],
      ]}
      ticks={[
        { label: 'Done', on: p.status === 'done', tone: 'checked' },
        { label: 'In progress', on: p.status === 'progress' },
        { label: 'Needs you', on: !!p.needsYou, tone: 'needs' },
      ]}
      foot={foot}
    />
  );
}

/* ---------- the small slips: pigeonholes and the result stacks ---------- */

/** A slip in a cover's pigeonhole on the switchboard; slides in from the left, 60 ms apart. */
export function HoleSlip({ children, i = 0 }: { children: React.ReactNode; i?: number }) {
  return (
    <span className="lc-hole__slip" style={vars({ '--i': i })}>
      {children}
    </span>
  );
}

/** A mini slip in a stand-in's stack on the Hand off result; slides in from the left, 90 ms apart. */
export function MiniSlip({ itemKey, title, i = 0, checked = true }: { itemKey: string; title: string; i?: number; checked?: boolean }) {
  return (
    <div className="lc-mini" style={vars({ '--i': i })}>
      <span className="lc-slip__key">{itemKey}</span>
      <span className="lc-mini__t">{title}</span>
      {checked && <Box label="Checked in Jira" on tone="checked" />}
    </div>
  );
}
