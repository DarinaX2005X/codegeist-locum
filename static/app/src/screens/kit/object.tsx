// The product's object on the kit page: the Hand off row in its seven states, then the slip before, during and after an absence.
import React from 'react';
import { BriefSlip, CaughtNote, HandoffNote, WaitingSlip, type BriefSlipProps, type HandoffRowState } from '../../kit';
import { S, facts, newPlan, pv, task, topic, type SBrief } from './sample';
import { Catch, PlanRow } from './compose';

const ROW_STATES: [string, string, HandoffRowState, string?][] = [
  ['Proposed by Locum', 'PAY-142', 'proposed'],
  ['Changed by you', 'PAY-151', 'changed', 'ben'],
  ['Locum suggests keeping it with Anna', 'PAY-88', 'keep'],
  ['Left out of this handoff', 'PAY-174', 'off'],
  ['Handing off', 'PAY-170', 'passing'],
  ['Handed off and checked', 'PAY-131', 'passed'],
  ['Didn’t reach Jira, retry', 'PAY-117', 'dropped'],
];

function RowStates() {
  const plan = newPlan();
  return (
    <div className="lc-dialog kit-rowsframe">
      <div className="lc-rows">
        {ROW_STATES.map(([label, key, st, pid]) => {
          if (pid) plan.picks[key] = pid;
          const snap = { ...plan, picks: { ...plan.picks } };
          return (
            <React.Fragment key={key}>
              <div className="kit-rowlabel lc-label lc-quiet">{label}</div>
              <PlanRow plan={snap} t={task(key)} state={st} />
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
}

const LAST_DECISION = { text: 'Let’s keep the retry limit at five and fix the order of writes instead of raising it.', cite: 'Anna Lindqvist, Thu 10 Dec' };

export function AnnaHandoffNote() {
  return (
    <HandoffNote
      time="Mon 14 Dec, 09:31"
      to={pv('ben')}
      from={pv('anna')}
      back="Wed 6 Jan"
      facts={facts(S.facts(task('PAY-142'), 'ben'))}
      due="Wed 16 Dec"
      readFirst={[{ title: 'Refunds: how retries work' }, { title: 'Payments runbook, section 4' }]}
      lastDecision={LAST_DECISION}
      openQuestion="Does the fix need a backfill for refunds dropped since 1 Dec?"
      pronoun="she"
    />
  );
}

export function BenCaughtNote() {
  const t = topic('refunds');
  return (
    <CaughtNote
      time="Tue 15 Dec, 12:03"
      cover={pv('ben')}
      absent={pv('anna')}
      topicName={t.label}
      arrivedAs="A mention of Anna by Dmitri Volkov: “Is the retry limit configurable per merchant?”"
      facts={facts(S.coverFacts(t, 'ben'))}
      lastWord={LAST_DECISION}
      back="Wed 6 Jan"
      pronoun="she"
    />
  );
}

export function briefProps(b: SBrief): BriefSlipProps {
  const self = b.who === 'anna';
  return {
    item: { key: b.key, title: b.title },
    who: self ? null : pv(b.who),
    via: self ? (b.held ? 'held' : 'kept') : b.caught ? 'caught' : 'handed',
    status: b.status,
    needsYou: !!b.needs,
    what: b.what,
    comments: b.comments,
  };
}

function Waiting() {
  const e = S.coverLog[3];
  return (
    <WaitingSlip
      label={e.kind}
      time={e.time}
      item={e.item}
      from={e.from}
      facts={facts(e.facts)}
      openLabel={`Open ${e.item.key}`}
      actionLabel="Approve as manager"
    />
  );
}

const Labeled = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div>
    <div className="lc-label lc-quiet kit-statelabel">{label}</div>
    {children}
  </div>
);
const col: React.CSSProperties = { display: 'grid', gap: 'var(--s-5)', alignContent: 'start' };

export function TheSlip() {
  return (
    <section className="kit-sec" id="object" aria-labelledby="object-h">
      <header>
        <h2 className="lc-title" id="object-h">The slip</h2>
        <p>Everything that reaches someone who is out becomes a slip: caught and passed on, held for them, handed off before they leave, given back when they return. The rows below are the Hand off window’s states; the slips after them are the same object before, during and after an absence.</p>
      </header>
      <RowStates />
      <div className="kit-slips">
        <Labeled label="Before: the handoff note in the issue"><AnnaHandoffNote /></Labeled>
        <div style={col}>
          <Labeled label="During: caught and passed to the cover"><Catch c={S.catches[0]} /></Labeled>
          <Labeled label="During: undone from the switchboard"><Catch c={S.catches[3]} state="undone" /></Labeled>
          <Labeled label="During: no cover can take it"><Waiting /></Labeled>
        </div>
        <div style={col}>
          <Labeled label="After: the return briefing, needs you"><BriefSlip {...briefProps(S.briefing[1])} /></Labeled>
          <Labeled label="After: done while away"><BriefSlip {...briefProps(S.briefing[0])} /></Labeled>
        </div>
      </div>
    </section>
  );
}
