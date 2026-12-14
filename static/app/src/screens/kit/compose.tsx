// How the kit page turns the sample into kit props. The same mapping a real screen does from the engine's plan and events.
import React from 'react';
import {
  CatchSlip, ChangedNote, HandoffRow, PickerTrigger, StandInPicker, replyLines, weekSay,
  type CatchSlipProps, type HandoffRowState, type PickMenu, type PickerTriggerProps,
} from '../../kit';
import { KEEP, P, S, anna, backOf, cover, dueOf, facts, loadFor, plain, pv, rowState, topic, type Plan, type SCatch, type STask } from './sample';

export function pickMenu(plan: Plan, t: STask): PickMenu {
  const base = plan.base[t.key];
  const why = (pid: string) => plain(S.facts(t, pid)[0].text);
  const opt = (id: string) => ({ id, person: pv(id), why: why(id), load: loadFor(plan, id) });
  return {
    label: `Who takes ${t.key}`,
    pick: base !== KEEP ? opt(base) : undefined,
    also: S.candidates(t).filter((c) => c.id !== base).map((c) => opt(c.id)),
    unfit: S.unfit(t).map((u) => ({ id: u.id, person: pv(u.id), why: u.why })),
    keep: { name: 'Nobody, keep with Anna', why: base === KEEP ? `Locum suggests this: ${plain(S.facts(t, KEEP)[0].text)}` : 'It waits for her return' },
  };
}

export function triggerFor(plan: Plan, t: STask, pid: string, st?: HandoffRowState): Omit<PickerTriggerProps, 'expanded' | 'onClick'> {
  if (pid === KEEP) return { forLabel: 'Stays with', name: 'Anna, nobody takes it', keep: true, ariaLabel: `Stand-in for ${t.key}` };
  const load = loadFor(plan, pid);
  return { forLabel: st === 'passed' ? 'Now with' : 'For', name: P[pid].name, person: pv(pid), say: weekSay(load), load, ariaLabel: `Stand-in for ${t.key}` };
}

const STATUS_TEXT: Partial<Record<HandoffRowState, string>> = {
  passing: 'Assigning in Jira',
  passed: 'Checked in Jira, note added',
  dropped: 'Jira didn’t answer in time. Anna still has it.',
};

export interface RowHandlers {
  onChoose?: (key: string, pid: string) => void;
  onToggle?: (key: string, on: boolean) => void;
  onRetry?: (key: string) => void;
  /** Live: the picker opens. Static galleries show the closed trigger. */
  live?: boolean;
  /** Bumps when the receiver changes, so the reasons arrive again. */
  changedKey?: string;
}

export function PlanRow({ plan, t, state, h = {} }: { plan: Plan; t: STask; state?: HandoffRowState; h?: RowHandlers }) {
  const pid = plan.picks[t.key];
  const st = state ?? rowState(plan, t.key);
  const locked = st === 'passing' || st === 'passed';
  const trig = { ...triggerFor(plan, t, pid, st), disabled: locked };
  const base = plan.base[t.key];
  const note =
    st === 'changed' ? <ChangedNote suggested={base === KEEP ? 'keeping it with Anna' : P[base].short} onUse={() => h.onChoose?.(t.key, base)} />
    : st === 'keep' && base === KEEP ? <span>Locum suggests keeping this with Anna</span>
    : st === 'off' ? <span>Not in this handoff</span>
    : null;
  return (
    <HandoffRow
      item={{ key: t.key, title: t.title, desc: t.desc }}
      due={dueOf(t)}
      state={st}
      selected={plan.selected.has(t.key)}
      onToggle={(on) => h.onToggle?.(t.key, on)}
      whyHead={pid === KEEP ? 'Why it stays' : `Why ${P[pid].short}`}
      facts={facts(pid === KEEP ? S.facts(t, KEEP) : S.facts(t, pid, 0, { week: false }))}
      factsKey={h.changedKey === t.key ? pid : undefined}
      picker={
        h.live ? (
          <StandInPicker menu={pickMenu(plan, t)} value={pid} onChange={(id) => h.onChoose?.(t.key, id)} trigger={trig} />
        ) : (
          <div className="lc-picker"><PickerTrigger {...trig} /></div>
        )
      }
      note={note}
      statusText={(!state && plan.stateText[t.key]) || STATUS_TEXT[st]}
      onRetry={() => h.onRetry?.(t.key)}
    />
  );
}

/* ---------- catches ---------- */

export function replyFor(c: SCatch): string[] {
  const t = topic(c.topic);
  const who = cover[c.topic];
  return replyLines({
    absentShort: anna.short,
    back: backOf(anna),
    did: c.did,
    coverName: who !== 'hold' ? P[who].name : undefined,
    topicName: t.label,
    approves: 'refunds',
    fallback: { name: P[cover.refunds].name, topicName: 'Refunds' },
    absentPronoun: 'she',
    coverPronoun: 'he',
  });
}

const didText = (c: SCatch) => {
  const id = cover[c.topic];
  const short = id !== 'hold' ? P[id].short : '';
  return {
    assigned: `Assigned it to ${short} and replied in the thread`,
    watcher: `Added ${short} as a watcher and replied in the thread`,
    approver: `Made ${short} the approver and replied in the thread`,
    held: 'Kept it for Anna and replied in the thread',
  }[c.did];
};

export function catchProps(c: SCatch, o: { compact?: boolean; state?: CatchSlipProps['state'] } = {}): CatchSlipProps {
  const id = cover[c.topic];
  const t = topic(c.topic);
  return {
    label: c.label,
    time: c.time,
    ago: c.ago,
    item: c.item,
    from: c.from,
    absent: pv('anna'),
    cover: id === 'hold' ? null : pv(id),
    topicName: t.label,
    reply: replyFor(c),
    did: didText(c),
    facts: facts(S.coverFacts(t, id)),
    compact: o.compact,
    state: o.state,
    undoneText: `Undone at 12:06: reply deleted, ${id === 'hold' ? 'nothing else changed' : `${P[id].short} no longer has it`}.`,
    openLabel: `Open ${c.item.key.startsWith('Q1') ? 'page' : c.item.key}`,
  };
}

export function Catch(props: { c: SCatch; compact?: boolean; state?: CatchSlipProps['state']; onUndo?: () => void; onRedo?: () => void }) {
  return <CatchSlip {...catchProps(props.c, props)} onUndo={props.onUndo} onRedo={props.onRedo} />;
}
