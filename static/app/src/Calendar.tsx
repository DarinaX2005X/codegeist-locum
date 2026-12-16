import React, { useState } from 'react';
import { dayLabel, daysBetween, addDays } from '@shared/engine';
import { backOnDate } from '../../../src/backend/cover/text';
import { Icon, Button } from './kit';
import { today } from './rehearsal';
import { Portrait } from './Portrait';
import type { CoverAssignment, TopicRef } from '@shared/types';

const monthOf = (date: string) => date.slice(0, 7) + '-01';
const deltaMonth = (date: string, n: number) => {
  const x = new Date(monthOf(date) + 'T00:00:00Z');
  x.setUTCMonth(x.getUTCMonth() + n);
  return x.toISOString().slice(0, 10);
};
const asLabel = (date: string) => dayLabel(date) + ' ' + date.slice(0, 4);

export function Calendar({
  from,
  to,
  pass,
  apply,
  disabled,
  loading,
  demo,
  resetPicks,
}: {
  from: string;
  to: string;
  pass: boolean;
  apply: (f: string, t: string, p: boolean) => void;
  disabled: boolean;
  loading: string;
  demo: boolean;
  resetPicks: boolean;
}) {
  const [first, start] = useState(from),
    [last, end] = useState(to),
    [forward, send] = useState(pass);
  const [second, switchEnd] = useState(false);
  const [month, turn] = useState(monthOf(from));
  const [cursor, aim] = useState(from);
  const count = daysBetween(month, deltaMonth(month, 1));
  const offset = (new Date(month).getUTCDay() + 6) % 7;
  const min = disabled ? from : second ? first : today();
  const max = disabled ? to : second ? addDays(first, 365) : '9999-12-30';
  const focusDate = (date: string) => {
    aim(date);
    turn(monthOf(date));
    requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>('.dategrid [tabindex="0"]')?.focus(),
    );
  };
  const select = (date: string) => {
    if (second) {
      end(date);
      switchEnd(false);
    } else {
      start(date);
      switchEnd(true);
      if (last < date || daysBetween(date, last) > 365) end(date);
    }
    aim(date);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const shifts: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: 7, ArrowUp: -7 };
    if (!Object.hasOwn(shifts, e.key)) return;
    e.preventDefault();
    const d = addDays(cursor, shifts[e.key]);
    if (d >= min && d <= max) focusDate(d);
  };
  const flip = (n: number) => {
    const next = deltaMonth(month, n);
    turn(next);
    aim(next < min ? min : next);
  };
  const changed = first !== from || last !== to;
  return (
    <div className="datebox">
      <section className="datepage">
        <header className="line">
          <button
            type="button"
            aria-label="Previous month"
            disabled={month <= monthOf(min)}
            onClick={() => flip(-1)}
          >
            <Icon name="back" size={20} />
          </button>
          <strong aria-live="polite">
            {new Date(month).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
          </strong>
          <button
            type="button"
            aria-label="Next month"
            disabled={month >= monthOf(max)}
            onClick={() => flip(1)}
          >
            <Icon name="routed" size={20} />
          </button>
        </header>
        <div
          className="dategrid"
          role="group"
          aria-label={second ? 'Choose last day out' : 'Choose first day out'}
          onKeyDown={onKey}
        >
          {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => (
            <small key={d}>{d}</small>
          ))}
          {Array.from({ length: count }, (_, i) => {
            const date = addDays(month, i);
            return (
              <button
                type="button"
                key={date}
                style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
                aria-label={asLabel(date)}
                aria-pressed={date >= first && date <= last}
                data-edge={date === first || date === last}
                disabled={disabled || date < min || date > max || !!loading}
                tabIndex={cursor === date ? 0 : -1}
                onClick={() => select(date)}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      </section>
      <section className="dateform">
        <div className="endpoints">
          {[first, last].map((d, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={second === !!i}
              disabled={disabled || !!loading}
              onClick={() => {
                switchEnd(!!i);
                focusDate(d);
              }}
            >
              <small>{i ? 'Last day out' : 'First day out'}</small>
              <b>{dayLabel(d)}</b>
            </button>
          ))}
        </div>
        <div className="backdate" aria-live="polite">
          <Icon name="back" size={20} />
          Back on {dayLabel(backOnDate(last))} · UTC
        </div>
        <div className="kind" aria-label="On arrival" role="group">
          {[true, false].map((x) => (
            <button
              type="button"
              key={String(x)}
              aria-pressed={forward === x}
              disabled={disabled || !!loading}
              onClick={() => send(x)}
            >
              {x ? 'Reply and pass on' : 'Reply only'}
            </button>
          ))}
        </div>
        <small>
          {forward
            ? 'Move Jira assignments and add watchers for mentions.'
            : 'Mention your stand-in in the reply. Ownership stays with you.'}{' '}
          Approval rights stay unchanged.
        </small>
        {(changed || (!demo && forward !== pass)) && resetPicks && (
          <small role="status">A new plan resets your picks.</small>
        )}
        {!disabled && (
          <Button
            variant="primary"
            wide
            disabled={!!loading || first < today()}
            onClick={() => apply(first, last, forward)}
          >
            {demo ? 'Done' : 'Find my stand-ins'}
          </Button>
        )}
      </section>
    </div>
  );
}

// In a long absence, keep the selected day visible and use week steps.
export function DayStrip({
  routes,
  topic,
  when,
  from,
  to,
  choose,
  name,
}: {
  routes: CoverAssignment[];
  topic: TopicRef;
  when: string;
  from: string;
  to: string;
  choose: (date: string) => void;
  name: (id: string | null) => string;
}) {
  const start = addDays(from, Math.floor(daysBetween(from, when) / 7) * 7);
  const days = Array.from({ length: Math.min(7, daysBetween(start, to) + 1) }, (_, i) => addDays(start, i));
  const lanes = routes.filter((a) => a.topic === topic);
  const split = lanes.length > 1;
  const paged = daysBetween(from, to) > 6;
  return (
    <div className="daystrip" aria-label="Preview day" role="group">
      {paged && (
        <button
          aria-label="Earlier week"
          disabled={from === start}
          onClick={() => choose(addDays(start, -7))}
        >
          <Icon name="back" />
        </button>
      )}
      {days.map((d) => {
        const lane = lanes.find((a) => a.from <= d && a.to >= d);
        const label = dayLabel(d) + (split && lane ? ', ' + name(lane.cover) : '');
        return (
          <button
            key={d}
            onClick={() => choose(d)}
            aria-label={label}
            title={label}
            aria-pressed={when === d}
          >
            {split &&
              lane &&
              (lane.cover ? (
                <Portrait id={lane.cover} name={name(lane.cover)} size={24} />
              ) : (
                <Icon name="ramp" />
              ))}
            <span>{dayLabel(d).slice(0, 3)}</span>
            <b>{Number(d.slice(-2))}</b>
          </button>
        );
      })}
      {paged && (
        <button
          aria-label="Later week"
          disabled={to <= addDays(start, 6)}
          onClick={() => choose(addDays(start, 7))}
        >
          <Icon name="routed" />
        </button>
      )}
    </div>
  );
}
