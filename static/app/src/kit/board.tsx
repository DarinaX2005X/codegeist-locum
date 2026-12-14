// The in/out board, home: one ruled row per person over four working weeks (design/kit/kit.js ioBoard).
// An absence is a strip of slip paper laid along the row; a planned one is pencilled in. Days when a topic
// of someone who is out has no cover sit on that absence as wine marks, and the same gaps are listed above.
import React from 'react';
import { Icon } from './icons';
import { Avatar, Button } from './primitives';
import { Magnet } from './inout';
import type { PersonView } from './types';
import { flag } from './util';

/* ---------- the screen frame shared by the working screens ---------- */

export function Screen({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={className ? `lc-screen ${className}` : 'lc-screen'}>{children}</div>;
}

export interface ScreenHeadProps {
  title: React.ReactNode;
  /** The display size, for result and return headlines. */
  display?: boolean;
  intro?: React.ReactNode;
  /** What stands at the right of the head: Ask Locum, the desks being covered, the main action. */
  children?: React.ReactNode;
}

export function ScreenHead({ title, display, intro, children }: ScreenHeadProps) {
  return (
    <div className="lc-screenhead">
      <div>
        <h1 className={display ? 'lc-display' : 'lc-title'}>{title}</h1>
        {intro && (
          <p className={display ? 'lc-body lc-quiet' : 'lc-small lc-quiet'} style={{ margin: display ? 'var(--s-2) 0 0' : '4px 0 0' }}>
            {intro}
          </p>
        )}
      </div>
      {children}
    </div>
  );
}

/* ---------- the board ---------- */

export interface IoDay {
  letter: string; // «M»
  title: string; // «Mon 14 Dec»
  today?: boolean;
  /** «Christmas Day»: hatched for everyone. */
  holiday?: string;
}

export interface IoBoardProps {
  weeks: { label: string; start: number }[]; // «Week of 14 Dec», index of its Monday
  days: IoDay[];
  children: React.ReactNode;
  label?: string;
}

export function IoBoard({ weeks, days, children, label = 'In and out board' }: IoBoardProps) {
  return (
    <div className="lc-io" role="table" aria-label={label}>
      <div className="lc-io__row lc-io__head">
        <span />
        <span />
        <div className="lc-io__days lc-io__weeks">
          {weeks.map((w) => (
            <span key={w.start} className="lc-label lc-quiet" style={{ gridColumn: `${w.start + 1} / span 5` }}>
              {w.label}
            </span>
          ))}
        </div>
        <span />
      </div>
      <div className="lc-io__row lc-io__head">
        <span className="lc-label lc-quiet">Person</span>
        <span className="lc-label lc-quiet">In or out</span>
        <div className="lc-io__days">
          {days.map((d, i) => (
            <span key={i} className="lc-io__letter" data-today={flag(d.today)} title={d.title}>
              {d.holiday ? '' : d.letter}
            </span>
          ))}
        </div>
        <span />
      </div>
      {children}
    </div>
  );
}

export interface IoCell {
  holiday?: string;
  today?: boolean;
  /** The person is out that day: no fill. */
  out?: boolean;
  /** How full the day is with work due, 0 to 100. */
  fill: number;
}

export interface IoAbsence {
  from: number; // day index
  to: number;
  why: string; // «Vacation»
  back: string; // «Wed 6 Jan»
  planned?: boolean;
  /** «Anna Lindqvist out Mon 14 Dec to Tue 5 Jan, vacation». */
  label: string;
  covers?: PersonView[];
  /** «3 people cover 5 topics». */
  coverText?: string;
  onOpen?: () => void;
}

export interface IoGap {
  from: number;
  to: number;
  label: string; // «Refunds»
  title: string; // «Refunds has no cover Mon 21 to Thu 24 Dec»
}

export interface IoRowProps {
  person: PersonView;
  out: boolean;
  magnet: { label: string; onClick?: () => void };
  /** A planned absence named under the magnet: «Out Mon 21 to Thu 24 Dec». */
  later?: string;
  cells: IoCell[];
  absences: IoAbsence[];
  gaps?: IoGap[];
  /** «Cover map» on anyone out. */
  action?: React.ReactNode;
}

export function IoRow({ person, out, magnet, later, cells, absences, gaps = [], action }: IoRowProps) {
  return (
    <div className="lc-io__row" data-person={person.id}>
      <span className="lc-person">
        <Avatar person={person} away={out} />
        <span className="lc-person__text">
          <span className="lc-person__name">{person.name}</span>
          <span className="lc-person__role">{person.role}</span>
        </span>
      </span>
      <span className="lc-io__mag">
        <Magnet state={out ? 'out' : 'in'} label={magnet.label} onClick={magnet.onClick} />
        {later && <span className="lc-small lc-quiet">{later}</span>}
      </span>
      <div className="lc-io__days">
        {cells.map((c, i) => (
          <span key={i} className="lc-io__cell" style={{ gridColumn: i + 1 }} data-holiday={flag(c.holiday)} title={c.holiday} data-today={flag(c.today)}>
            {c.holiday || c.out ? null : <i style={{ height: `${Math.min(100, c.fill)}%` }} />}
          </span>
        ))}
        {absences.map((a) => (
          <button key={`${a.from}-${a.to}`} type="button" className="lc-io__span" style={{ gridColumn: `${a.from + 1} / ${a.to + 2}` }} data-planned={flag(a.planned)} aria-label={a.label} onClick={a.onOpen}>
            <span className="lc-io__spantext">
              <span className="lc-io__spanword">{a.why}</span>
              <span className="lc-io__back">back {a.back}</span>
            </span>
            {a.covers && a.covers.length > 0 && (
              <span className="lc-io__covers">
                {a.covers.map((c) => <Avatar key={c.id} person={c} size={24} />)}
                {a.coverText && <span className="lc-small">{a.coverText}</span>}
              </span>
            )}
          </button>
        ))}
        {gaps.map((g) => (
          <span key={`${g.label}-${g.from}`} className="lc-io__gap" style={{ gridColumn: `${g.from + 1} / ${g.to + 2}` }} title={g.title}>
            {g.label}
          </span>
        ))}
      </div>
      <span>{action}</span>
    </div>
  );
}

/* ---------- gaps in cover, listed above the board ---------- */

export interface GapLine {
  key: string;
  text: React.ReactNode;
  action?: { label: string; onClick?: () => void };
}

export function GapList({ hint, lines }: { hint: string; lines: GapLine[] }) {
  if (!lines.length) return null;
  return (
    <div className="lc-gaps" role="region" aria-label="Gaps in cover">
      <div className="lc-gaps__head">
        <Icon name="week" />
        <b>{lines.length === 1 ? 'One topic has' : `${lines.length} topics have`} no cover on some days</b>
        <span className="lc-small lc-quiet">{hint}</span>
      </div>
      {lines.map((l) => (
        <div key={l.key} className="lc-gaps__line">
          <span>{l.text}</span>
          {l.action && <Button compact onClick={l.action.onClick}>{l.action.label}</Button>}
        </div>
      ))}
    </div>
  );
}
