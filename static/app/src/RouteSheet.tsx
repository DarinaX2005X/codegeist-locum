import React, { useState, useRef } from 'react';
import type { CoverAssignment, TopicRef, Person } from '@shared/types';
import { dayLabel, rangeLabel, sentence } from '@shared/engine';
import { backOnDate } from '../../../src/backend/cover/text';
import { Button, Icon } from './kit';
import { DayStrip } from './Calendar';
import { Portrait } from './Portrait';
import type { mergeChoice } from './decisions';

type Named = { name: (id: string | null) => string };
type Dated = Named & { routes: CoverAssignment[]; from: string; to: string };

export function RequestSheet({
  when,
  routes,
  topic,
  from,
  to,
  name,
  demo,
  text,
  onSave,
  changeIssue,
}: Dated & {
  when: string;
  topic: TopicRef;
  demo: boolean;
  text: string;
  onSave: (date: string, value: string) => void;
  changeIssue?: () => void;
}) {
  const [d, set] = useState(when),
    [value, edit] = useState(text);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(d, value.trim());
      }}
    >
      {demo && (
        <label>
          Request text
          <textarea
            value={value}
            onChange={(e) => edit(e.target.value)}
            name="request"
            maxLength={180}
            rows={3}
            required
          />
          <small>Routes by topic · {routes.find((a) => a.topic === topic)?.topicName}</small>
        </label>
      )}
      <div>
        <b>Arrival on {dayLabel(d)}</b>
        <DayStrip {...{ routes, topic, from, to, name }} when={d} choose={set} />
      </div>
      <Button variant="primary" disabled={!value.trim()} type="submit">
        {demo ? 'Use request' : 'Use date'}
      </Button>
      {changeIssue && <Button onClick={changeIssue}>Change issue</Button>}
    </form>
  );
}
export function RouteSheet({
  route,
  when,
  name,
  editable,
  others,
  pick,
}: Named & {
  route: CoverAssignment;
  when: string;
  editable: boolean;
  others: Person[];
  pick: (next: Parameters<typeof mergeChoice>[1]) => void;
}) {
  const [oneDay, setOneDay] = useState(false),
    [filter, search] = useState('');
  const full = route.topic === 'other';
  const options = (
    full ? others.map((p) => p.accountId) : route.runnersUp.filter((c) => !c.excluded).map((c) => c.accountId)
  )
    .filter((id) => id !== route.cover)
    .concat(route.cover ? [''] : []);
  const results = options.filter((id) =>
    name(id || null)
      .toLocaleLowerCase()
      .includes(filter.trim().toLocaleLowerCase()),
  );
  const unavailable = route.runnersUp.filter((c) => c.excluded);
  const why = route.evidence[0]?.phrase;
  return (
    <>
      <div className="selected-person">
        {route.cover ? (
          <Portrait id={route.cover} name={name(route.cover)} size={64} />
        ) : (
          <Icon name="ramp" size={20} />
        )}
        <div>
          <b>{name(route.cover)}</b>
          <small>
            {why ? sentence(why) : route.text || (route.cover ? 'Your choice' : 'This work stays with you.')}
          </small>
        </div>
      </div>
      {editable && options.length > 0 && (
        <>
          {!full && route.from !== route.to ? (
            <div className="kind" role="group" aria-label="Change dates">
              <button type="button" aria-pressed={!oneDay} onClick={() => setOneDay(false)}>
                {rangeLabel(route.from, route.to)}
              </button>
              <button type="button" aria-pressed={oneDay} onClick={() => setOneDay(true)}>
                {dayLabel(when)} only
              </button>
            </div>
          ) : (
            <small>For {rangeLabel(route.from, route.to)}</small>
          )}
          {options.length > 6 && (
            <input
              type="search"
              value={filter}
              onChange={(e) => search(e.target.value)}
              aria-label="Find stand-in"
              placeholder="Search by name"
            />
          )}
          <div className="alternatives">
            {results.length === 0 && <p>No matching name</p>}
            {results.map((id) => {
              const candidate = route.runnersUp.find((r) => r.accountId === id);
              const fact = candidate?.evidence[0]?.phrase;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() =>
                    pick({
                      topic: route.topic,
                      from: oneDay ? when : route.from,
                      to: oneDay ? when : route.to,
                      cover: id || null,
                    })
                  }
                >
                  {id ? <Portrait id={id} name={name(id)} size={42} /> : <Icon name="ramp" size={20} />}
                  <span>
                    {name(id || null)}
                    {fact && <small>{sentence(fact)}</small>}
                  </span>
                  <Icon name="routed" size={20} />
                </button>
              );
            })}
          </div>
        </>
      )}
      {(unavailable.length > 0 || route.evidence.length > 1) && (
        <details>
          <summary>More evidence</summary>
          {route.evidence.slice(1).map((e, i) => (
            <p key={i}>{sentence(e.phrase)}</p>
          ))}
          {unavailable.map((c) => (
            <p key={c.accountId}>
              {name(c.accountId)} · {c.excluded?.detail}
            </p>
          ))}
        </details>
      )}
    </>
  );
}

export function CopyPlan({ from, to, name, demo, owner, routes }: Dated & { demo: boolean; owner: string }) {
  const [state, set] = useState<'ready' | 'copied' | 'manual'>('ready');
  const field = useRef<HTMLTextAreaElement>(null);
  const note = [
    (demo ? 'Sample · ' : '') +
      owner +
      ' is away ' +
      rangeLabel(from, to) +
      ' (UTC). Back on ' +
      dayLabel(backOnDate(to)) +
      '.',
    ...routes.map(
      (r) =>
        r.topicName +
        (r.from !== from || r.to !== to ? ' (' + rangeLabel(r.from, r.to) + ')' : '') +
        ' → ' +
        (r.cover ? name(r.cover) : 'Wait for ' + owner),
    ),
  ].join('\n');
  async function copy() {
    try {
      await navigator.clipboard.writeText(note);
      set('copied');
    } catch {
      set('manual');
      requestAnimationFrame(() => {
        field.current?.focus();
        field.current?.select();
      });
    }
  }
  return (
    <div className="copyplan">
      <Button wide variant="primary" icon={state === 'copied' ? 'check' : 'similar'} onClick={copy}>
        {state === 'copied' ? 'Coverage note copied' : 'Copy coverage note'}
      </Button>
      {state === 'manual' && (
        <label>
          Copy the selected note
          <textarea ref={field} readOnly value={note} rows={5} />
        </label>
      )}
    </div>
  );
}
