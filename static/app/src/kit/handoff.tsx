// The Hand off window: the row in its seven states, the crew of stand-ins' weeks above the button,
// and the dialog frame shared with Mark out (design/kit/kit.js row, crewCard, crew, dialog).
import React, { useEffect, useId, useRef } from 'react';
import { Icon } from './icons';
import { Avatar, Button, DueFact, Fact, TextLink, openAddress } from './primitives';
import type { FactView, HandoffRowState, LoadView, PersonView } from './types';
import { DayLabels, Week, WeekSay, weekSay } from './week';
import { cx, flag } from './util';

/* ---------- the row ---------- */

const STATUS: Partial<Record<HandoffRowState, string>> = {
  passing: 'Assigning in Jira',
  passed: 'Checked in Jira, note added',
};

export interface HandoffRowProps {
  item: { key: string; title: string; desc?: string; href?: string };
  due?: { when: string; soon?: boolean };
  state: HandoffRowState;
  selected: boolean;
  onToggle?: (selected: boolean) => void;
  /** «Why Ben», «Why it stays». */
  whyHead: string;
  facts: FactView[];
  /** Change it when the receiver changes: the facts arrive again (300 ms). */
  factsKey?: string;
  onOpenFact?: (i: number) => void;
  /** The picker (StandInPicker, or a PickerTrigger in a static view). */
  picker: React.ReactNode;
  /** Under the picker when nothing is running: «Your pick. Locum suggested Ben.», «Not in this handoff». */
  note?: React.ReactNode;
  /** While passing, after it passed or failed: «Reading back from Jira», «Jira didn’t answer in time. Anna still has it.» */
  statusText?: string;
  onRetry?: () => void;
}

export function HandoffRow(p: HandoffRowProps) {
  const st = p.state;
  const running = st === 'passing' || st === 'passed' || st === 'dropped';
  const locked = st === 'passing' || st === 'passed';
  return (
    <div className="lc-row" data-key={p.item.key} data-state={st}>
      <label className="lc-tick lc-row__tick">
        <input type="checkbox" checked={p.selected && st !== 'off'} disabled={locked} aria-label={`Include ${p.item.key} in this handoff`} onChange={(e) => p.onToggle?.(e.target.checked)} />
      </label>
      <div className="lc-row__task">
        <div className="lc-row__title">
          <span className="lc-row__key">{p.item.key}</span>
          {p.item.href ? (
            <a href={p.item.href} title={p.item.title} onClick={(e) => { e.preventDefault(); openAddress(p.item.href!); }}>{p.item.title}</a>
          ) : (
            <span className="t" title={p.item.title}>{p.item.title}</span>
          )}
          {p.due && <DueFact when={p.due.when} soon={p.due.soon} />}
        </div>
        {p.item.desc && <div className="lc-row__desc">{p.item.desc}</div>}
        <div className="lc-row__why">
          <span className="lc-row__whyhead">{p.whyHead}</span>
          {p.facts.map((f, i) => (
            <Fact key={`${p.factsKey ?? ''}${i}`} kind={f.kind} changed={!!p.factsKey} onOpen={p.onOpenFact && (() => p.onOpenFact!(i))}>
              {f.text}
            </Fact>
          ))}
        </div>
      </div>
      <div className="lc-row__for">
        {p.picker}
        {running ? (
          <div className="lc-row__status" role="status">
            {st === 'passed' && <Icon name="check" />}
            {st === 'dropped' && <Icon name="close" />}
            <span>{p.statusText ?? STATUS[st]}</span>
            {st === 'dropped' && (
              <Button variant="retry" compact icon="retry" onClick={p.onRetry}>
                Retry
              </Button>
            )}
          </div>
        ) : (
          <div className="lc-row__note">{p.note}</div>
        )}
      </div>
    </div>
  );
}

/** The note under a receiver the manager changed. */
export function ChangedNote({ suggested, onUse }: { suggested: string; onUse?: () => void }) {
  return (
    <>
      <span>Your pick. Locum suggested {suggested}.</span>
      <TextLink quiet small onClick={onUse}>Use Locum’s pick</TextLink>
    </>
  );
}

/* ---------- the crew: each stand-in's week with this handoff, right above the button ---------- */

export interface CrewCardProps {
  person: PersonView;
  /** How many items this person takes in this handoff. */
  takes: number;
  ownerShort: string;
  load: LoadView;
  letters: string[];
  /** Flashes the accent tint after a pick moved work to or from this person. */
  touched?: boolean;
  dayNames?: string[];
}

export function CrewCard({ person, takes, ownerShort, load, letters, touched, dayNames }: CrewCardProps) {
  const say = weekSay(load, { dayNames });
  return (
    <div className="lc-crew__card" data-pid={person.id} data-none={flag(!takes)} data-touched={flag(touched)}>
      <span className="lc-person">
        <Avatar person={person} size={24} />
        <span className="lc-person__text">
          <span className="lc-person__name lc-small">{person.name}</span>
          <span className="lc-crew__count">{takes ? `Takes ${takes} from ${ownerShort}` : `Takes nothing from ${ownerShort}`}</span>
        </span>
      </span>
      <span className="lc-crew__week">
        <DayLabels letters={letters} days={5} />
        <Week load={load} mid dayNames={dayNames} />
      </span>
      <WeekSay say={say} />
    </div>
  );
}

export function Crew({ ownerShort, children }: { ownerShort: string; children: React.ReactNode }) {
  return (
    <>
      <div className="lc-crew__head">
        <span className="lc-heading">Their week with this handoff</span>
        <span className="lc-small lc-quiet">Grey is work they already have, red print is what they take from {ownerShort}</span>
      </div>
      <div className="lc-crew" aria-label="What each stand-in's week looks like with this handoff">
        {children}
      </div>
    </>
  );
}

/* ---------- the dialog frame ---------- */

export interface DialogProps {
  title: string;
  /** The person the dialog is about. */
  person?: PersonView;
  /** Quiet facts under the title, each its own span. */
  sub?: React.ReactNode[];
  /** The end of the head: the close button by default, the large magnet in Mark out. */
  end?: React.ReactNode;
  onClose?: () => void;
  /** The inset bar under the head (the track record). */
  bar?: React.ReactNode;
  foot?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

export function Dialog({ title, person, sub, end, onClose, bar, foot, className, children }: DialogProps) {
  const id = useId();
  return (
    <section className={cx('lc-dialog', className)} role="dialog" aria-labelledby={id}>
      <header className="lc-dialog__head">
        {person ? <Avatar person={person} size={40} /> : <span />}
        <div>
          <h2 className="lc-title" id={id}>{title}</h2>
          {sub && sub.length > 0 && (
            <div className="lc-dialog__sub">
              {sub.map((s, i) => <span key={i}>{s}</span>)}
            </div>
          )}
        </div>
        {end ?? (
          <Button variant="quiet" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </Button>
        )}
      </header>
      {bar && <div className="lc-dialog__bar">{bar}</div>}
      {children}
      {foot && <footer className="lc-dialog__foot">{foot}</footer>}
    </section>
  );
}

/** The consequence sentence on the left, cancel and the one primary action on the right. */
export function DialogActions({ consequence, over, children }: { consequence: React.ReactNode; over?: boolean; children: React.ReactNode }) {
  return (
    <div className="lc-dialog__actions">
      <span className="lc-dialog__consequence" data-over={flag(over)} aria-live="polite">{consequence}</span>
      <span style={{ display: 'flex', gap: 'var(--s-2)' }}>{children}</span>
    </div>
  );
}

/* ---------- modal: a dialog floating over the screen ---------- */

/** Scrim, focus kept inside, Escape and a click on the scrim close it, focus returns to what opened it. */
export function Modal({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const first = box.current?.querySelector<HTMLElement>('input, button:not([disabled]), [tabindex]:not([tabindex="-1"])');
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); onClose(); }
      if (e.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll<HTMLElement>('a[href], input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])')];
      if (!all.length) return;
      const [a, z] = [all[0], all[all.length - 1]];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); before?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="lc-modal" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="lc-modal__box" ref={box}>{children}</div>
    </div>
  );
}
