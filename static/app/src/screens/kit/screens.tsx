// The composed screens of the kit page: the in/out board, Mark out, the live switchboard, replies in the thread,
// the issue panel, the live Hand off window and its result, the pad «While you were out», the empty site.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AskField, BeforeYouGo, BriefSlip, Button, CoverHead, CoverRow, Crew, CrewCard, Desks, Dialog, DialogActions, GapList,
  Icon, InOut, IoBoard, IoRow, MarkOutBody, MarkOutWhen, Field, Notice, Pad, Pigeonhole, Policy, ResultTop, Screen,
  ScreenHead, Seg, Slip, SlipItem, Stack, Stacks, StandInPicker, StartActions, StartArea, StartArt, Stages, SwitchEmpty,
  SwitchLayout, TextField, TextLink, ThreadReply, Tick, TwoNotes, dayParts, markImageUrl, weekSay, isOverSay,
  type HandoffRowState, type PickMenu,
} from '../../kit';
import {
  CREW, KEEP, P, S, anna, backOf, cover, facts, incomingKeys, loadFor, newPlan, plain, pv, span, task, topic,
  type Plan, type SCatch,
} from './sample';
import { Catch, PlanRow, replyFor } from './compose';
import { AnnaHandoffNote, BenCaughtNote, briefProps } from './object';

const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

function KitSection({ id, title, intro, children }: { id: string; title: string; intro?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="kit-sec" id={id} aria-labelledby={`${id}-h`}>
      <header>
        <h2 className="lc-title" id={`${id}-h`}>{title}</h2>
        {intro && <p>{intro}</p>}
      </header>
      {children}
    </section>
  );
}

/* ---------- the in/out board ---------- */

function Board() {
  const picks = S.plan();
  const gaps = S.gaps(cover);
  const covers = [...new Set(Object.values(cover).filter((x) => x !== 'hold'))];
  const topicsCovered = Object.values(cover).filter((x) => x !== 'hold').length;
  return (
    <Screen>
      <ScreenHead title="Payments team" intro="Who is in and out over the next four weeks, and how full each day is with work due. Slide someone’s magnet to mark them out. Wine marks days when a topic of someone who is out has no cover.">
        <div className="lc-askslot"><AskField id="ask-board" /></div>
      </ScreenHead>
      <GapList
        hint="Fix these before the day comes, or Locum holds those items for Anna"
        lines={gaps.map((g) => ({
          key: g.topic.id,
          text: <><b>{g.topic.label}</b> while Anna is out: {P[g.id].name}, who covers it, is out too {span(g.from, g.to)}.</>,
          action: { label: 'Choose another cover', onClick: () => scrollTo('screen-markout') },
        }))}
      />
      <IoBoard
        weeks={S.WEEKS.map(([w, i]) => ({ label: `Week of ${w}`, start: i }))}
        days={S.DAY_LETTERS.map((d, i) => ({ letter: d, title: S.dayName(i), today: i === S.TODAY, holiday: S.HOLIDAYS[i] }))}
      >
        {S.BOARD.map((id) => {
          const p = P[id];
          const keys = S.TEAM.includes(id) && id !== 'anna' ? S.tasks.filter((t) => picks[t.key] === id).map((t) => t.key) : [];
          const load = S.loadOf(id, keys);
          const out = S.isAway(p);
          const isAnna = id === 'anna';
          return (
            <IoRow
              key={id}
              person={pv(id)}
              out={!!out}
              magnet={{ label: out ? `${p.short} is out. Change` : `Mark ${p.short} out`, onClick: isAnna ? () => scrollTo('screen-markout') : undefined }}
              later={!out && p.later ? `Out ${span(p.later.from, p.later.to)}` : undefined}
              cells={S.DAYS.map((_, i) => {
                const d = i < 10 ? dayParts(load, i) : { ownH: 0, inH: 0 };
                return { holiday: S.HOLIDAYS[i], today: i === S.TODAY, out: S.outOn(id, i), fill: d.ownH + d.inH };
              })}
              absences={S.spans(id).map((s) => ({
                from: s.from, to: s.to, why: s.why, back: s.back, planned: s.from > S.TODAY,
                label: `${p.name} out ${span(s.from, s.to)}, ${s.why.toLowerCase()}`,
                covers: isAnna ? covers.map(pv) : undefined,
                coverText: isAnna ? `${covers.length} people cover ${topicsCovered} topics` : undefined,
                onOpen: isAnna ? () => scrollTo('screen-markout') : undefined,
              }))}
              gaps={isAnna ? gaps.map((g) => {
                const label = g.topic.label.split(' ').pop()!.replace(/^./, (c) => c.toUpperCase());
                return { from: g.from, to: g.to, label, title: `${g.topic.label} has no cover ${span(g.from, g.to)}` };
              }) : []}
              action={out ? <Button compact variant="quiet" onClick={isAnna ? () => scrollTo('screen-markout') : undefined}>Cover map</Button> : null}
            />
          );
        })}
      </IoBoard>
    </Screen>
  );
}

/* ---------- Mark out ---------- */

type Why = 'Vacation' | 'Sick' | 'Conference' | 'Other';
type Mode = 'reply-and-pass' | 'reply-only';

function coverMenu(t: ReturnType<typeof topic>, base: string): PickMenu {
  const why = (id: string) => plain(S.coverFacts(t, id)[0].text);
  const cands = S.coverCandidates(t);
  return {
    label: `Who covers ${t.label}`,
    pick: base !== 'hold' ? { id: base, person: pv(base), why: why(base) } : undefined,
    also: cands.filter((c) => c.id !== base).map((c) => ({ id: c.id, person: pv(c.id), why: why(c.id) })),
    unfit: [],
    keep: { name: 'Nobody, hold for Anna', why: base === 'hold' ? `Locum suggests this: ${plain(S.coverFacts(t, 'hold')[0].text)}` : 'Items on this topic wait for her return' },
  };
}

function MarkOut() {
  const [why, setWhy] = useState<Why>('Vacation');
  const [mode, setMode] = useState<Mode>('reply-and-pass');
  const [tell, setTell] = useState(true);
  const [map, setMap] = useState<Record<string, string>>(() => ({ ...cover }));
  const gaps = S.gaps(map);
  const tr = S.trackRecord;
  const people = new Set(Object.values(map).filter((x) => x !== 'hold')).size;
  return (
    <Dialog
      className="lc-markout"
      title="Mark Anna out"
      person={pv('anna')}
      sub={['Everything that arrives for her goes to the colleague who knows that topic, with a reply in the thread']}
      end={<InOut state="out" large />}
      foot={
        <DialogActions over={gaps.length > 0} consequence={`From Mon 14 Dec, new work for Anna goes to ${people} people. ${gaps.length ? `${gaps.length} topics have no cover on some days.` : ''}`}>
          <Button variant="quiet">Cancel</Button>
          <Button variant="primary">Mark Anna out, back 6 Jan</Button>
        </DialogActions>
      }
    >
      <MarkOutBody>
        <MarkOutWhen>
          <TextField label="Out from" id="mo-from" icon="due" defaultValue="Mon 14 Dec 2026" />
          <TextField label="Back on" id="mo-back" icon="due" defaultValue="Wed 6 Jan 2027" />
          <Field label="Why">
            <Seg label="Why" value={why} onChange={setWhy} options={(['Vacation', 'Sick', 'Conference', 'Other'] as Why[]).map((w) => ({ value: w, label: w }))} />
          </Field>
        </MarkOutWhen>
        <div className="lc-cover">
          <CoverHead title="Who covers what">
            Topics come from what reached Anna in the last 90 days. On this site the cover Locum picks was the person who finished the work in <b>{tr.hits} of {tr.cases}</b> past reassignments.
          </CoverHead>
          {S.topics.map((t) => {
            const id = map[t.id];
            const g = gaps.find((x) => x.topic.id === t.id);
            const trigger = id === 'hold'
              ? { forLabel: 'Hold for', name: 'Anna, it waits for her', keep: true }
              : { forLabel: t.kind === 'approvals' ? 'Deputy' : 'Covered by', name: P[id].name, person: pv(id), say: g ? `Out ${span(g.from, g.to)}` : 'In all the time Anna is out', over: !!g };
            return (
              <CoverRow
                key={t.id}
                sign={t.kind}
                name={t.label}
                where={`${t.where}, ${t.kind === 'approvals' ? `${t.volume} approvals in 90 days` : `${t.volume} of her items in 90 days`}`}
                facts={facts(S.coverFacts(t, id))}
                gap={!!g}
                picker={<StandInPicker menu={coverMenu(t, cover[t.id])} value={id === 'hold' ? KEEP : id} onChange={(v) => setMap((m) => ({ ...m, [t.id]: v === KEEP ? 'hold' : v }))} trigger={trigger} />}
              />
            );
          })}
        </div>
        <Policy
          heading="What Locum does when something arrives"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'reply-and-pass', title: 'Reply and pass it on', text: 'Assignments move to the cover. Mentions add the cover as a watcher, Anna stays on them.' },
            { value: 'reply-only', title: 'Reply only', text: 'Nothing changes hands. The thread says who covers, and the item waits on Anna’s pad.' },
          ]}
        >
          <Tick checked={tell} onChange={setTell}>Tell the sender again when Anna is back</Tick>
        </Policy>
        <BeforeYouGo
          text={`Anna has ${S.tasks.length} open issues. Hand them off now, or leave them with her and let Locum catch whatever moves on them.`}
          action="Hand off her open issues"
          onAction={() => scrollTo('screen-handoff')}
        />
      </MarkOutBody>
    </Dialog>
  );
}

/* ---------- the live switchboard ---------- */

function Switchboard({ shown, undone, arrived, onUndo, onRedo, empty }: { shown: SCatch[]; undone: Set<string>; arrived?: string; onUndo?: (id: string) => void; onRedo?: (id: string) => void; empty?: boolean }) {
  const desks = S.BOARD.filter((id) => S.isAway(P[id])).map((id) => ({ person: pv(id), back: backOf(P[id]) }));
  const by = new Map<string, SCatch[]>();
  shown.forEach((c) => { const id = cover[c.topic]; by.set(id, [...(by.get(id) ?? []), c]); });
  return (
    <Screen>
      <ScreenHead title="Switchboard" intro="Everything that arrives for someone who is out, as it arrives. Each catch can be undone.">
        <Desks desks={desks} />
      </ScreenHead>
      <SwitchLayout
        empty={empty}
        feed={empty ? (
          <SwitchEmpty>Mention <b>@Anna Lindqvist</b> in any PAY issue, or assign one to her. The catch lands here within seconds, and the reply appears in that issue.</SwitchEmpty>
        ) : (
          shown.map((c) => (
            <Catch key={c.id} c={c} compact state={undone.has(c.id) ? 'undone' : c.id === arrived ? 'arriving' : ''} onUndo={() => onUndo?.(c.id)} onRedo={() => onRedo?.(c.id)} />
          ))
        )}
        holes={[...by.entries()].map(([id, cs]) => (
          <Pigeonhole
            key={id}
            person={pv(id === 'hold' ? 'anna' : id)}
            name={id === 'hold' ? 'Held for Anna' : P[id].name}
            count={cs.length}
            slips={cs.map((c) => ({ key: c.id, label: c.item.key.startsWith('Q1') ? 'Roadmap page' : c.item.key }))}
          />
        ))}
      />
    </Screen>
  );
}

/* ---------- replies in the thread ---------- */

const authorOf = (c: SCatch) => {
  const hue = c.from.startsWith('Chlo') ? 80 : c.from.startsWith('Dmi') ? 200 : c.from.startsWith('Olga') ? 60 : 110;
  return { id: c.from, name: c.from.replace(/«.*»/, '').trim(), hue };
};

function Reply({ c }: { c: SCatch }) {
  return (
    <ThreadReply
      author={authorOf(c)}
      time={c.time}
      kind={c.kind}
      absentName="Anna Lindqvist"
      text={c.item.title}
      reply={replyFor(c)}
      where={c.where === 'confluence' ? 'Confluence' : 'Jira'}
    />
  );
}

const THREAD_LABEL = { assigned: 'Assignment, moved to the cover', watcher: 'Mention, cover added as watcher', approver: 'Approval, deputy made approver', held: 'Mention held for Anna (Confluence)' };

/* ---------- the live Hand off window ---------- */

function useHandoff() {
  const [plan, setPlan] = useState<Plan>(newPlan);
  const [changedKey, setChangedKey] = useState<string>();
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState(0);
  const [ran, setRan] = useState(0);
  const failOnce = useRef(new Set(['PAY-117']));
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); };

  const setRow = useCallback((key: string, st: HandoffRowState, text?: string) => {
    setPlan((p) => {
      const stateText = { ...p.stateText };
      if (text) stateText[key] = text; else delete stateText[key];
      return { ...p, state: { ...p.state, [key]: st }, stateText };
    });
  }, []);

  const choose = (key: string, pid: string) => {
    const prev = plan.picks[key];
    if (pid === prev) return;
    setPlan((p) => {
      const state = { ...p.state };
      delete state[key];
      return { ...p, picks: { ...p.picks, [key]: pid }, selected: new Set(p.selected).add(key), state };
    });
    setChangedKey(key);
    const flash = [prev, pid].filter((x) => x && x !== KEEP);
    setTouched(new Set(flash));
    later(() => setTouched(new Set()), 900);
  };
  const toggle = (key: string, on: boolean) => setPlan((p) => {
    const selected = new Set(p.selected);
    if (on) selected.add(key); else selected.delete(key);
    return { ...p, selected };
  });
  const pass = (key: string, first: boolean, counted = false) => {
    if (!counted) setPending((n) => n + 1);
    setRow(key, 'passing', 'Assigning in Jira');
    later(() => setRow(key, 'passing', 'Reading back from Jira'), 520);
    later(() => {
      if (first && failOnce.current.has(key)) { failOnce.current.delete(key); setRow(key, 'dropped'); }
      else setRow(key, 'passed', 'Checked in Jira, note added');
      setPending((n) => n - 1);
    }, 1100);
  };

  const moving = S.tasks.filter((t) => plan.selected.has(t.key) && plan.picks[t.key] !== KEEP);
  const states = moving.map((t) => plan.state[t.key]);
  const failed = states.filter((s) => s === 'dropped').length;
  const ok = states.filter((s) => s === 'passed').length;
  const settled = ran > 0 && pending === 0 && states.every((s) => s === 'passed' || s === 'dropped');
  const done = settled && !failed;
  const over = CREW.filter((pid) => isOverSay(weekSay(loadFor(plan, pid)))).map((pid) => P[pid].short);
  const keeping = S.tasks.length - moving.length;

  const go = () => {
    if (pending) return;
    if (done) return scrollTo('result');
    const keys = moving.filter((t) => plan.state[t.key] !== 'passed').map((t) => t.key);
    if (!keys.length) return;
    setRan(keys.length);
    setPending((n) => n + keys.length);
    keys.forEach((k, i) => later(() => pass(k, true, true), Math.min(i * 160, 900)));
  };
  const retry = (key: string) => { setRan(1); pass(key, false); };

  const label = pending ? `Handing off ${ran}…`
    : settled ? (failed ? `Retry ${failed}` : 'See the result')
    : moving.length ? `Hand off ${moving.length} ${moving.length === 1 ? 'issue' : 'issues'}` : 'Nothing to hand off';
  const say = settled
    ? failed ? `${ok} handed off and checked. ${failed} didn’t reach Jira; Anna still has ${failed === 1 ? 'it' : 'them'}.` : `${ok} handed off and checked in Jira. New work for Anna goes to her cover map until Wed 6 Jan.`
    : over.length ? `${over.join(' and ')} would be over a full day this week. Change a stand-in or go ahead.` : `${keeping ? `${keeping} stays with Anna. ` : ''}Every stand-in gets a note in the issue.`;

  return { plan, changedKey, touched, choose, toggle, retry, go, label, say, sayOver: !settled && over.length > 0, busy: pending > 0, disabled: !moving.length && !settled };
}

function Handoff() {
  const h = useHandoff();
  const a = anna;
  const tr = S.trackRecord;
  return (
    <Dialog
      title="Hand off Anna’s open issues"
      person={pv('anna')}
      sub={[
        <><Icon name="out" /> Before she goes: {a.away!.why.toLowerCase()}, Mon 14 Dec to Tue 5 Jan</>,
        `${S.tasks.length} open issues, each with a stand-in Locum picked from your team’s history`,
      ]}
      bar={
        <>
          <span>On this site, the person who finished reassigned work was among Locum’s top three picks in <b>{tr.hits} of {tr.cases}</b> handoffs over the last {tr.months} months.</span>
          <TextLink small>How this is checked</TextLink>
        </>
      }
      foot={
        <>
          <div>
            <Crew ownerShort="Anna">
              {CREW.map((pid) => (
                <CrewCard key={pid} person={pv(pid)} takes={incomingKeys(h.plan, pid).length} ownerShort="Anna" load={loadFor(h.plan, pid)} letters={S.DAY_LETTERS} touched={h.touched.has(pid)} />
              ))}
            </Crew>
          </div>
          <DialogActions consequence={h.say} over={h.sayOver}>
            <Button variant="quiet">Cancel</Button>
            <Button variant="primary" busy={h.busy} disabled={h.disabled} onClick={h.go}>{h.label}</Button>
          </DialogActions>
        </>
      }
    >
      <div className="lc-dialog__body">
        <div className="lc-rows">
          {S.tasks.map((t) => (
            <PlanRow key={t.key} plan={h.plan} t={t} h={{ live: true, onChoose: h.choose, onToggle: h.toggle, onRetry: h.retry, changedKey: h.changedKey }} />
          ))}
        </div>
      </div>
    </Dialog>
  );
}

function Result() {
  const picks = S.plan();
  const by: Record<string, typeof S.tasks> = {};
  S.tasks.forEach((t) => { (by[picks[t.key]] ??= []).push(t); });
  const moved = S.tasks.filter((t) => picks[t.key] !== KEEP);
  return (
    <Screen>
      <ResultTop
        title="Anna is covered"
        actions={<><Button variant="primary" onClick={() => scrollTo('screen-switch')}>Open the switchboard</Button><Button>Export CSV</Button></>}
      >
        {moved.length} issues went to {Object.keys(by).filter((k) => k !== KEEP).length} people. Locum read each one back from Jira, and every stand-in has a note in the issue. Until she is back on Wed 6 Jan, whatever new arrives for her goes to her cover map.
      </ResultTop>
      <Stacks>
        {CREW.filter((pid) => by[pid]?.length).map((pid) => <Stack key={pid} person={pv(pid)} items={by[pid].map((t) => ({ key: t.key, title: t.title }))} />)}
      </Stacks>
      <TwoNotes>
        <Notice icon="held"><b>Stays with Anna</b><br />{(by[KEEP] ?? []).map((t) => `${t.key} ${t.title}`).join('')}. Only she touched 7 of 8 linked items.</Notice>
        <Notice icon="external"><b>Change these by hand</b><br />{S.byHand.map((b, i) => <React.Fragment key={b.what}>{i > 0 && <br />}<TextLink>{b.what}</TextLink></React.Fragment>)}</Notice>
      </TwoNotes>
    </Screen>
  );
}

/* ---------- the pad: While you were out ---------- */

function Briefing() {
  const items = [...S.briefing].sort((a, b) => (b.needs ? 1 : 0) - (a.needs ? 1 : 0));
  const needs = items.filter((b) => b.needs).length;
  const back = S.briefing.filter((b) => b.who !== 'anna' && b.status !== 'done').length;
  return (
    <Screen>
      <ScreenHead display title="While you were out" intro={`Mon 14 Dec to Tue 5 Jan. Locum caught ${S.catches.length + 1} things for you and ${S.tasks.length - 1} issues were handed off. ${needs} need you first.`}>
        <Button variant="primary" style={{ height: 'var(--h-field)' }}>Take back {back} unfinished</Button>
      </ScreenHead>
      <Pad>{items.map((b) => <BriefSlip key={b.key} {...briefProps(b)} />)}</Pad>
    </Screen>
  );
}

/* ---------- the empty site ---------- */

function Start({ pending }: { pending?: boolean }) {
  const lines = ['ben', 'anna', 'chloe'].map((id) => {
    const p = P[id];
    const out = S.isAway(p);
    return { person: pv(id), state: (out ? 'out' : 'in') as 'out' | 'in', note: out ? `until ${backOf(p).replace('Mon ', '')}` : undefined, load: S.loadOf(id, id === 'ben' ? ['PAY-142'] : []) };
  });
  const t = task('PAY-142');
  return (
    <StartArea
      title="Try Locum on a sample team first"
      text="Locum picks stand-ins from a team’s history, and this site doesn’t have much yet. The sample is a separate project with seven people and 90 days of work. Your own projects stay as they are, and you can remove the sample in one click."
      action={pending ? (
        <Stages stages={[
          { text: 'Creating the Payments sample project', st: 'done' },
          { text: 'Adding 7 people with their roles', st: 'now' },
          { text: 'Writing 90 days of issues, comments and pages', st: 'todo' },
        ]} />
      ) : (
        <StartActions primary="Create a sample team" secondary="Pick someone from my team" />
      )}
      art={<StartArt lines={lines} slip={<Slip kind="Handed to you" fields={[['For', 'Ben Okafor'], ['Item', <SlipItem itemKey={t.key} title={t.title} />]]} />} />}
    />
  );
}

/* ---------- the page part with every composed screen ---------- */

export function KitScreens() {
  const [shown, setShown] = useState<SCatch[]>(() => [...S.catches].reverse());
  const [undone, setUndone] = useState<Set<string>>(new Set());
  const [arrived, setArrived] = useState<string>();
  const arrive = () => {
    if (shown.some((c) => c.id === S.incoming.id)) return;
    setShown((s) => [S.incoming, ...s]);
    setArrived(S.incoming.id);
  };
  const undo = (id: string) => setUndone((u) => new Set(u).add(id));
  const redo = (id: string) => setUndone((u) => { const n = new Set(u); n.delete(id); return n; });
  const panelThread = useMemo(() => (arrived ? S.incoming : S.catches[3]), [arrived]);
  const t = task('PAY-142');

  return (
    <>
      <KitSection id="screen-home" title="In/out board (home)" intro="Four working weeks. Absences sit on each person’s row; days when a topic or an approval of someone who is out has no cover are flagged on that person’s absence and listed above the board.">
        <div className="kit-frame"><Board /></div>
      </KitSection>

      <KitSection id="screen-markout" title="Mark out" intro="Opens when a magnet is slid to Out. Dates, the cover map per topic with reasons, the policy, the approvals deputy, and the step before she goes.">
        <div className="kit-frame kit-frame--modal"><MarkOut /></div>
      </KitSection>

      <KitSection id="screen-switch" title="Switchboard" intro="Live. The kit button below stands in for a real event, a mention of Anna in PAY-142: the slip drops in, the counts beside it update, and the issue panel’s reply changes. Undo works on every slip.">
        <div><Button onClick={arrive} disabled={!!arrived}>Kit only: send an @mention of Anna</Button></div>
        <div className="kit-frame"><Switchboard shown={shown} undone={undone} arrived={arrived} onUndo={undo} onRedo={redo} /></div>
        <div className="kit-frame"><Switchboard shown={[]} undone={undone} empty /></div>
      </KitSection>

      <KitSection id="screen-threads" title="Replies in the thread" intro="Plain text, posted once per thread per absence by the app user Locum, so the author line is the signature. First line: who is out and when they are back. Second line: who covers that topic and what happened to the item.">
        <div className="kit-frame kit-frame--pad">
          <div className="lc-threads">
            {[S.catches[0], S.catches[3], S.catches[2], S.catches[1]].map((c) => (
              <div key={c.id}>
                <div className="lc-label lc-quiet kit-statelabel">{THREAD_LABEL[c.did]}</div>
                <Reply c={c} />
              </div>
            ))}
          </div>
        </div>
      </KitSection>

      <KitSection id="screen-panel" title="Issue panel" intro="What the cover sees inside the Jira issue: a caught item, then an issue handed off before Anna left.">
        <div className="kit-frame">
          <div className="kit-issue">
            <div className="kit-issue__jira">
              <span className="lc-small lc-quiet">Payments / PAY-142</span>
              <h2 className="lc-heading" style={{ fontSize: 20 }}>Refund webhook retries stop after the third attempt</h2>
              <p className="lc-small lc-quiet">{t.desc}</p>
            </div>
            <div className="kit-issue__panel">
              <div className="kit-issue__ph"><img src={markImageUrl} alt="" width={14} height={19} /><span className="lc-strong lc-small">Anna is out until Wed 6 Jan. Ben covers this.</span></div>
              <BenCaughtNote />
            </div>
            <div><Reply key={panelThread.id} c={panelThread} /></div>
          </div>
        </div>
        <div className="kit-frame">
          <div className="kit-issue">
            <div className="kit-issue__panel" style={{ border: 0, padding: 0 }}>
              <div className="kit-issue__ph"><img src={markImageUrl} alt="" width={14} height={19} /><span className="lc-strong lc-small">Anna is out until 6 Jan. Ben has this now.</span></div>
              <AnnaHandoffNote />
            </div>
          </div>
        </div>
      </KitSection>

      <KitSection id="screen-handoff" title="Before you go: hand off" intro="A step of Mark out. Live: change a stand-in, untick a row, press the button. One issue fails on the first try to show the retry.">
        <div className="kit-frame kit-frame--modal"><Handoff /></div>
        <div className="kit-frame" id="result"><div id="s-result"><Result /></div></div>
      </KitSection>

      <KitSection id="screen-brief" title="While you were out">
        <div className="kit-frame"><Briefing /></div>
      </KitSection>

      <KitSection id="screen-empty" title="Empty site">
        <div className="kit-frame kit-frame--pad"><Start /></div>
        <div className="kit-frame kit-frame--pad"><Start pending /></div>
      </KitSection>
    </>
  );
}
