// Brand, tokens and controls of the kit page (design/kit/index.html #brand, #tokens, #controls).
import React from 'react';
import {
  AskField, Box, Button, DayLabels, DueFact, Fact, InOut, Logo, Mark, Menu, Person, PickerTrigger, Tick, TextLink,
  Week, WeekLine, appIconUrl, type FieldState, type LoadView,
} from '../../kit';
import { KEEP, P, S, backOf, dueOf, facts, newPlan, pv, task } from './sample';
import { pickMenu, triggerFor } from './compose';

export function Brand() {
  return (
    <section className="kit-sec" id="brand" aria-labelledby="brand-h">
      <h2 className="lc-title" id="brand-h" hidden>Brand</h2>
      <div className="kit-brand">
        <div>
          <div className="kit-brand__logo"><Logo /></div>
          <p className="lc-title kit-brand__slogan">Nobody waits on an empty desk</p>
          <p className="lc-body kit-brand__desc">
            When someone on your team is out, Locum catches everything addressed to them in Jira, Jira Service Management and Confluence: new assignments, mentions and approval requests. Within seconds each one goes to the colleague who knows that topic, and a short reply in the thread tells everyone who has it now. Before they leave, one window hands off their open issues. When they come back, a «While you were out» pad shows what happened and gives back what is theirs.
          </p>
        </div>
        <div className="kit-marks">
          <div className="kit-mark">
            <div className="kit-mark__sizes">{[72, 32, 16].map((h) => <span key={h} style={{ height: h }}><Mark height={h} /></span>)}</div>
            <span className="lc-small lc-quiet">Mark, 72, 32 and 16 px</span>
          </div>
          <div className="kit-mark kit-mark--accent">
            <div className="kit-mark__sizes">{[72, 32, 16].map((h) => <span key={h} style={{ height: h }}><Mark height={h} mono /></span>)}</div>
            <span className="lc-small">One colour on the accent</span>
          </div>
          <div className="kit-mark kit-mark--dark">
            <div className="kit-mark__sizes">
              <img src={appIconUrl} alt="Locum app icon" width={72} height={72} />
              <img src={appIconUrl} alt="" width={32} height={32} />
              <img src={appIconUrl} alt="" width={16} height={16} />
            </div>
            <span className="lc-small">App icon and favicon</span>
          </div>
        </div>
      </div>
    </section>
  );
}

const COLORS: [string, string, string][] = [
  ['field', '--color-field', 'Page background, #F8F5F1'],
  ['surface', '--color-surface', 'Rows, dialog, panels, #FEFCFB'],
  ['inset', '--color-inset', 'Grouped plates, left-out rows, #F2EDE8'],
  ['line', '--color-line', 'Board rules, field borders, #DED8D3'],
  ['text', '--color-text', 'Ink, 15.7 on surface, #291F1B'],
  ['text-quiet', '--color-text-quiet', 'Secondary text, 6.4 on surface, #665B55'],
  ['accent', '--color-accent', 'The pad’s red print: what is being covered now, #BF451F'],
  ['slip', '--color-slip', 'Message slip paper, #FCEAE2'],
  ['load', '--color-load', 'Work a person already has, #ACA29C'],
  ['checked', '--color-checked', 'Read back from Jira, 5.1 on surface, #317A45'],
  ['dropped', '--color-dropped', 'Did not reach, over a full day, #9F2349'],
  ['focus', '--color-focus', 'Keyboard focus ring, #2063B0'],
];

const SPACING: [number, string][] = [[4, 'inside a chip'], [8, 'related controls'], [12, 'inside a group'], [16, 'row padding'], [24, 'between groups'], [32, 'screen padding'], [48, 'before the main thing'], [72, 'between regions']];

export function Tokens() {
  return (
    <section className="kit-sec" id="tokens" aria-labelledby="tokens-h">
      <header>
        <h2 className="lc-title" id="tokens-h">Tokens</h2>
        <p>Every value lives in tokens.css. Names say what a colour does, so the dark set is designed, not inverted.</p>
      </header>
      <div className="kit-colors">
        {COLORS.map(([name, v, what]) => (
          <div key={name} className="kit-color">
            <span className="kit-color__sw" style={{ background: `var(${v})` }} />
            <span className="lc-strong lc-small">{name}</span>
            <span className="lc-small lc-quiet">{what}</span>
          </div>
        ))}
      </div>
      <div className="kit-type">
        <div className="kit-type__row"><span className="lc-small lc-quiet">Display, 44, print 760</span><span className="lc-display">Anna Lindqvist</span></div>
        <div className="kit-type__row"><span className="lc-small lc-quiet">Figure, 30, print 760</span><span className="lc-figure">3 <span className="lc-unit">days to catch up</span></span></div>
        <div className="kit-type__row"><span className="lc-small lc-quiet">Title, 24, print 760</span><span className="lc-title">Hand off Anna’s work</span></div>
        <div className="kit-type__row"><span className="lc-small lc-quiet">Heading, 17, 600</span><span className="lc-heading">Issues she is assigned</span></div>
        <div className="kit-type__row"><span className="lc-small lc-quiet">Body, 15, 400 and 600</span><span className="lc-body"><b>Refund webhook retries stop after the third attempt.</b> Zoë Müller and Chloé Martin co-edited 12 pages, 0123456789.</span></div>
        <div className="kit-type__row"><span className="lc-small lc-quiet">Small, 13</span><span className="lc-small">5 Refunds issues closed in 90 days</span></div>
        <div className="kit-type__row"><span className="lc-small lc-quiet">Label, 12, print 600</span><span className="lc-label">Why you</span></div>
      </div>
      <div className="kit-geo">
        <div className="kit-space">
          <span className="lc-label lc-quiet">Spacing</span>
          {SPACING.map(([w, what]) => <span key={w}><i style={{ width: w }} /><span className="lc-small">{w} {what}</span></span>)}
        </div>
        <div className="kit-space">
          <span className="lc-label lc-quiet">Corners</span>
          <div className="kit-shapes">
            {(['s', 'm', 'l'] as const).map((r, i) => <span key={r} className="kit-shape lc-small" style={{ borderRadius: `var(--r-${r})`, boxShadow: 'var(--shadow-contact)' }}>{[4, 8, 14][i]}</span>)}
          </div>
        </div>
        <div className="kit-space">
          <span className="lc-label lc-quiet">Height</span>
          <div className="kit-shapes">
            {[['Resting', 'contact'], ['Raised', 'raised'], ['Floating', 'float']].map(([l, s]) => <span key={s} className="kit-shape lc-small" style={{ borderRadius: 'var(--r-m)', boxShadow: `var(--shadow-${s})` }}>{l}</span>)}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- controls ---------- */

const STATES = [['Rest', ''], ['Hover', 'hover'], ['Focus', 'focus'], ['Pressed', 'active'], ['Disabled', 'disabled'], ['Pending', 'busy']] as const;
const KINDS = [['primary', 'Hand off 8 issues'], ['secondary', 'Export CSV'], ['quiet', 'Cancel'], ['retry', 'Retry']] as const;

function ButtonsGallery() {
  return (
    <div className="kit-grid kit-grid--states">
      <span />
      {STATES.map(([l]) => <span key={l} className="lc-label lc-quiet">{l}</span>)}
      {KINDS.map(([kind, label]) => (
        <React.Fragment key={kind}>
          <span className="lc-small lc-quiet">{kind}</span>
          {STATES.map(([, s]) => (
            <span key={s}>
              <Button
                variant={kind}
                compact={kind === 'retry'}
                demo={s === 'hover' || s === 'focus' || s === 'active' ? s : undefined}
                disabled={s === 'disabled'}
                busy={s === 'busy'}
              >
                {s === 'busy' && kind === 'primary' ? 'Handing off 8…' : label}
              </Button>
            </span>
          ))}
        </React.Fragment>
      ))}
    </div>
  );
}

const ASK_STATES: FieldState[] = ['rest', 'focus', 'filled', 'pending', 'error'];

const pad = (a: number[]) => a.concat(new Array(10 - a.length).fill(0));
const L = (own: number[], inc: number[]): LoadView => ({ own: pad(own), incoming: pad(inc) });
const WEEKS: [string, LoadView][] = [
  ['Room every day', L([0.5, 1, 0, 0.5, 1], [0, 0, 0, 0, 0])],
  ['Busy midweek', L([0.5, 1, 1.5, 1, 0.5], [0, 0, 0, 0, 0])],
  ['With incoming work', L([0.5, 1, 1, 0.5, 0], [0, 0.5, 0.5, 1, 0])],
  ['Over a full day', L([1, 1.5, 1, 1, 0.5], [0.5, 1.5, 0.5, 0, 0])],
];

const inoutOf = (id: string) => {
  const p = P[id];
  const out = S.isAway(p);
  return <InOut key={id} state={out ? 'out' : 'in'} note={out ? `until ${backOf(p).replace('Mon ', '')}` : undefined} />;
};

export function Controls() {
  const plan = newPlan();
  const t = task('PAY-142');
  return (
    <section className="kit-sec" id="controls" aria-labelledby="controls-h">
      <header>
        <h2 className="lc-title" id="controls-h">Controls</h2>
        <p>One corner, one row height and one icon stroke for all of them.</p>
      </header>
      <div className="kit-block">
        <h3 className="lc-heading">Buttons</h3>
        <ButtonsGallery />
      </div>
      <div className="kit-block">
        <h3 className="lc-heading">Links</h3>
        <span className="kit-row">
          <TextLink>Refunds: how retries work</TextLink>
          <TextLink demoHover>Hovered link</TextLink>
          <TextLink quiet>Quiet link</TextLink>
        </span>
      </div>
      <div className="kit-block">
        <h3 className="lc-heading">Tick boxes</h3>
        <p className="lc-small lc-quiet" style={{ margin: 0 }}>The first row picks what goes into a handoff. The printed boxes below live on slips, where the state is ticked.</p>
        <div>
          <TickRow />
          <span className="kit-row" style={{ marginTop: 'var(--s-3)' }}>
            <Box label="Done" on={false} />
            <Box label="Handed off and checked" on tone="checked" />
            <Box label="In progress" on />
            <Box label="Needs you" on tone="needs" />
          </span>
        </div>
      </div>
      <div className="kit-block">
        <h3 className="lc-heading">Ask Locum</h3>
        <div className="kit-ask">
          {ASK_STATES.map((s) => (
            <div key={s}>
              <div className="lc-label lc-quiet kit-statelabel">{s[0].toUpperCase() + s.slice(1)}</div>
              <AskField id={`ask-${s}`} state={s} value={s === 'filled' || s === 'pending' ? 'What is due for Anna before Friday?' : undefined} />
            </div>
          ))}
        </div>
      </div>
      <div className="kit-block">
        <h3 className="lc-heading">People and the in/out magnet</h3>
        <div>
          <span className="kit-row">
            <Person person={pv('ben')} />
            <Person person={pv('chloe')} size={40} />
            <Person person={pv('lena')} away role="Sick leave, back Mon 21 Dec" />
          </span>
          <span className="kit-row" style={{ marginTop: 'var(--s-4)' }}>
            {['ben', 'anna', 'lena'].map(inoutOf)}
          </span>
        </div>
      </div>
      <div className="kit-block">
        <h3 className="lc-heading">Facts</h3>
        <p className="lc-small lc-quiet" style={{ margin: 0 }}>Each fact opens the issues or pages it was counted from.</p>
        <div>
          <div className="lc-facts">
            <DueFact {...dueOf(task('PAY-131'))} />
            <DueFact {...dueOf(task('PAY-151'))} />
            {facts(S.facts(t, 'ben')).map((f, i) => <Fact key={`b${i}`} kind={f.kind}>{f.text}</Fact>)}
            {facts(S.facts(task('PAY-88'), KEEP)).map((f, i) => <Fact key={`k${i}`} kind={f.kind}>{f.text}</Fact>)}
            <Fact kind="similar" demoHover>Hovered: opens the 5 issues</Fact>
          </div>
        </div>
      </div>
      <div className="kit-block">
        <h3 className="lc-heading">The week</h3>
        <p className="lc-small lc-quiet" style={{ margin: 0 }}>A cell is one normal working day. Grey is work the person already has, red print is what this handoff adds, and a fill that rises above the cell is more than a full day.</p>
        <div>
          <div className="kit-weeks">
            {WEEKS.map(([l, w]) => (
              <div key={l}>
                <div className="lc-label lc-quiet kit-statelabel">{l}</div>
                <WeekLine load={w} />
              </div>
            ))}
          </div>
          <div style={{ marginTop: 'var(--s-5)', maxWidth: 560 }}>
            <DayLabels letters={S.DAY_LETTERS} />
            <Week load={WEEKS[3][1]} full offDays={[8, 9]} />
          </div>
        </div>
      </div>
      <div className="kit-block">
        <h3 className="lc-heading">Stand-in picker</h3>
        <div className="kit-pickers">
          <div><div className="lc-label lc-quiet kit-statelabel">Locum’s pick</div><div className="lc-picker"><PickerTrigger {...triggerFor(plan, t, 'ben')} /></div></div>
          <div><div className="lc-label lc-quiet kit-statelabel">Hover</div><div className="lc-picker"><PickerTrigger {...triggerFor(plan, t, 'marco')} demoHover /></div></div>
          <div><div className="lc-label lc-quiet kit-statelabel">Nobody, keep with Anna</div><div className="lc-picker"><PickerTrigger {...triggerFor(plan, task('PAY-88'), KEEP)} /></div></div>
          <div>
            <div className="lc-label lc-quiet kit-statelabel">Open</div>
            <div className="lc-picker"><PickerTrigger {...triggerFor(plan, t, 'ben')} expanded /></div>
            <Menu menu={pickMenu(plan, t)} selected="ben" isStatic />
          </div>
        </div>
      </div>
    </section>
  );
}

/** Live tick boxes, starting in the kit's three states. */
function TickRow() {
  const [a, setA] = React.useState(false);
  const [b, setB] = React.useState(true);
  return (
    <span className="kit-row">
      <Tick checked={a} onChange={setA}>Not included</Tick>
      <Tick checked={b} onChange={setB}>Included</Tick>
      <Tick checked disabled>Locked while handing off</Tick>
    </span>
  );
}
