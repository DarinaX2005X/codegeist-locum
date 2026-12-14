// The parts the composed screens are made of (design/kit/kit.js markOut, switchboard, resultScreen,
// briefingScreen, startArea, askField). Each part keeps the kit's markup; the screen decides the data.
import React from 'react';
import { Icon, type IconName } from './icons';
import { Avatar, Button, Fact, Facts, FieldBox, Field, type FieldState } from './primitives';
import { InOut, type InOutState } from './inout';
import { HoleSlip, MiniSlip, Slip } from './slip';
import type { FactView, LoadView, PersonView } from './types';
import { Week } from './week';
import { flag, vars } from './util';

/* ---------- Ask Locum ---------- */

const ASK_HELP: Record<FieldState, string> = {
  rest: 'Opens Rovo chat with the Locum agent',
  focus: '',
  filled: '',
  pending: 'Opening Rovo chat…',
  error: 'Rovo isn’t turned on for this site. An admin can turn it on in Atlassian Administration.',
};

export interface AskFieldProps {
  id: string;
  state?: FieldState;
  value?: string;
  onChange?: (value: string) => void;
  onAsk?: () => void;
  placeholder?: string;
  /** Replaces the help line for this state (for example the real reason Rovo could not open). */
  help?: string;
}

export function AskField({ id, state = 'rest', value, onChange, onAsk, placeholder = 'Who covers Anna this week?', help }: AskFieldProps) {
  const pending = state === 'pending';
  return (
    <Field label="Ask Locum" htmlFor={id} state={state} help={help ?? ASK_HELP[state]}>
      <FieldBox icon="ask" focus={state === 'focus'}>
        <input
          id={id}
          placeholder={placeholder}
          value={value ?? ''}
          readOnly={!onChange}
          aria-invalid={state === 'error' || undefined}
          onChange={(e) => onChange?.(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !pending) onAsk?.(); }}
        />
        <Button compact variant={pending ? 'secondary' : 'primary'} busy={pending} onClick={onAsk}>
          Ask in Rovo
        </Button>
      </FieldBox>
    </Field>
  );
}

/* ---------- Mark out ---------- */

export function MarkOutBody({ children }: { children: React.ReactNode }) {
  return <div className="lc-markout__body">{children}</div>;
}

/** Out from, Back on, Why: one row. */
export function MarkOutWhen({ children }: { children: React.ReactNode }) {
  return <div className="lc-markout__when">{children}</div>;
}

export function CoverHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="lc-cover__head">
      <span className="lc-heading">{title}</span>
      {children && <span className="lc-small lc-quiet">{children}</span>}
    </div>
  );
}

export type TopicSign = 'component' | 'space' | 'label' | 'approvals' | 'project';
const SIGN: Record<TopicSign, IconName> = { component: 'component', space: 'page', label: 'tag', approvals: 'approve', project: 'similar' };

export interface CoverRowProps {
  sign: TopicSign;
  name: string; // «Refunds»
  /** «Component in PAY, 14 of her items in 90 days». */
  where: string;
  facts: FactView[];
  /** The picker: a StandInPicker, or <div className="lc-picker"> around a trigger. */
  picker: React.ReactNode;
  /** The cover is out for part of the absence: dashed wine edge. */
  gap?: boolean;
  onOpenFact?: (i: number) => void;
}

/** One topic of the absent person's work, its reasons and who covers it. */
export function CoverRow({ sign, name, where, facts, picker, gap, onOpenFact }: CoverRowProps) {
  return (
    <div className="lc-cover__row" data-gap={flag(gap)}>
      <div className="lc-cover__topic">
        <span className="lc-cover__sign"><Icon name={SIGN[sign]} /></span>
        <div>
          <div className="lc-strong">{name}</div>
          <div className="lc-small lc-quiet">{where}</div>
        </div>
      </div>
      <div className="lc-cover__why">
        <Facts>
          {facts.map((f, i) => <Fact key={i} kind={f.kind} onOpen={onOpenFact && (() => onOpenFact(i))}>{f.text}</Fact>)}
        </Facts>
      </div>
      {picker}
    </div>
  );
}

export interface PolicyOptionView<T extends string> {
  value: T;
  title: string;
  text: string;
}

/** What Locum does with each catch: two large radio cards, and what follows them (the tick box). */
export function Policy<T extends string>({ heading, options, value, onChange, children }: { heading: string; options: PolicyOptionView<T>[]; value: T; onChange?: (v: T) => void; children?: React.ReactNode }) {
  return (
    <div className="lc-policy" role="radiogroup" aria-label={heading}>
      <span className="lc-heading">{heading}</span>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className="lc-policy__opt" onClick={() => onChange?.(o.value)}>
          <span className="lc-policy__mark" />
          <span>
            <b>{o.title}</b>
            <span className="lc-small lc-quiet">{o.text}</span>
          </span>
        </button>
      ))}
      {children}
    </div>
  );
}

/** The step before the person goes: their open issues, with the action that opens Hand off. */
export function BeforeYouGo({ text, action, onAction }: { text: React.ReactNode; action: string; onAction?: () => void }) {
  return (
    <div className="lc-before">
      <Icon name="arrived" size={20} />
      <div>
        <b>Before you go</b>
        <p className="lc-small lc-quiet" style={{ margin: '2px 0 0' }}>{text}</p>
      </div>
      <Button onClick={onAction}>{action}</Button>
    </div>
  );
}

/* ---------- Switchboard ---------- */

/** The desks being covered: one magnet at Out per absent person. */
export function Desks({ desks }: { desks: { person: PersonView; back: string }[] }) {
  return (
    <div className="lc-switch__desks">
      {desks.map((d) => (
        <InOut key={d.person.id} state="out" word={d.person.short ?? d.person.name.split(' ')[0]} note={`back ${d.back}`} />
      ))}
    </div>
  );
}

export function SwitchLayout({ feed, holes, empty }: { feed: React.ReactNode; holes?: React.ReactNode; empty?: boolean }) {
  return (
    <div className="lc-switch" data-empty={flag(empty)}>
      <div className="lc-switch__feed" aria-live="polite">{feed}</div>
      {!empty && (
        <aside className="lc-switch__holes">
          <span className="lc-heading">Where today’s catches went</span>
          <div>{holes}</div>
        </aside>
      )}
    </div>
  );
}

/** A cover's pigeonhole: the slips they received today. */
export function Pigeonhole({ person, name, count, slips }: { person: PersonView; name: string; count: number; slips: { key: string; label: string }[] }) {
  return (
    <div className="lc-hole">
      <div className="lc-hole__who">
        <Avatar person={person} size={24} />
        <span className="lc-small">
          <b>{name}</b>
          <br />
          <span className="lc-quiet">{count === 1 ? '1 catch' : `${count} catches`} today</span>
        </span>
      </div>
      <div className="lc-hole__slot">
        {slips.map((s, i) => <HoleSlip key={s.key} i={i}>{s.label}</HoleSlip>)}
      </div>
    </div>
  );
}

/** Nothing caught yet: the empty switchboard teaches by doing. */
export function SwitchEmpty({ children }: { children: React.ReactNode }) {
  return (
    <div className="lc-switch__empty">
      <Slip kind="Nothing caught yet" fields={[['Try it', children]]} />
    </div>
  );
}

/* ---------- Hand off result ---------- */

export function ResultTop({ title, children, actions }: { title: string; children: React.ReactNode; actions: React.ReactNode }) {
  return (
    <div className="lc-result__top">
      <div>
        <h1 className="lc-display">{title}</h1>
        <p className="lc-body lc-quiet lc-measure">{children}</p>
      </div>
      <div className="lc-result__actions">{actions}</div>
    </div>
  );
}

export function Stacks({ children }: { children: React.ReactNode }) {
  return <div className="lc-stacks">{children}</div>;
}

/** A stand-in with the slips they took, each ticked «Checked in Jira». */
export function Stack({ person, items }: { person: PersonView; items: { key: string; title: string; checked?: boolean }[] }) {
  return (
    <div className="lc-stack">
      <div className="lc-stack__who">
        <Avatar person={person} size={40} />
        <div>
          <div className="lc-strong">{person.name}</div>
          <div className="lc-small lc-quiet">{items.length === 1 ? 'Took 1 issue' : `Took ${items.length} issues`}</div>
        </div>
      </div>
      <div className="lc-stack__slips" style={vars({ '--n': items.length })}>
        {items.map((t, i) => <MiniSlip key={t.key} itemKey={t.key} title={t.title} i={i} checked={t.checked !== false} />)}
      </div>
    </div>
  );
}

export function TwoNotes({ children }: { children: React.ReactNode }) {
  return <div className="lc-cols lc-cols--even">{children}</div>;
}

/* ---------- the pad: While you were out ---------- */

export function Pad({ children }: { children: React.ReactNode }) {
  return <div className="lc-brief">{children}</div>;
}

/* ---------- the start area of an empty site ---------- */

export interface StartLine {
  person: PersonView;
  state: InOutState;
  note?: string;
  load: LoadView;
}

/** A piece of what the sample creates, cut by the edge: board rows and a slip. */
export function StartArt({ lines, slip }: { lines: StartLine[]; slip: React.ReactNode }) {
  return (
    <div className="lc-start__art" aria-hidden="true">
      {lines.map((l) => (
        <div key={l.person.id} className="lc-start__line">
          <Avatar person={l.person} />
          <span className="lc-strong lc-small">{l.person.name}</span>
          <InOut state={l.state} note={l.note} />
          <Week load={l.load} />
        </div>
      ))}
      <div className="lc-start__slip">{slip}</div>
    </div>
  );
}

export function StartArea({ title, text, action, art }: { title: string; text: React.ReactNode; action: React.ReactNode; art: React.ReactNode }) {
  return (
    <div className="lc-start">
      <div style={{ display: 'grid', gap: 'var(--s-4)' }}>
        <h1 className="lc-title">{title}</h1>
        <p className="lc-body lc-quiet" style={{ margin: 0, maxWidth: '46ch' }}>{text}</p>
        {action}
      </div>
      {art}
    </div>
  );
}

/** The start area's two actions: the primary at field height and a quiet alternative. */
export function StartActions({ primary, onPrimary, secondary, onSecondary }: { primary: string; onPrimary?: () => void; secondary?: string; onSecondary?: () => void }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--s-3)', alignItems: 'center' }}>
      <Button variant="primary" style={{ height: 'var(--h-field)' }} onClick={onPrimary}>{primary}</Button>
      {secondary && <Button variant="quiet" onClick={onSecondary}>{secondary}</Button>}
    </div>
  );
}
