import React, { useEffect, useState, useRef } from 'react';
import type {
  Absence,
  CoverEvent,
  CoverMap,
  Person,
  TopicRef,
  ReturnRow,
  ItemRef,
  HandoffPlan,
  TransferRun,
  Transfer,
  ResolverPayload,
} from '@shared/types';
import {
  addDays,
  buildCoverMap,
  dayLabel,
  decideCover,
  rangeLabel,
  rebalance,
  resolveTopic,
  routeItem,
} from '@shared/engine';
import { Button, Icon, catchLabel } from './kit';
import { callOrThrow as call, askLocum, openInJira } from './bridge/api';
import { arrival, crew, policy, questions, returnRow, sample, samplePlan, today } from './rehearsal';
import { backOnDate, replyText } from '../../../src/backend/cover/text';
import { Portrait } from './Portrait';
import logo from '@design/brand/locum-forest.svg';
import { Handoff, Returns } from './Transfers';
import { Circuit, Sheet } from './Circuit';
import './desk.css';

const embedded = window.parent !== window;
const tabs = ['Cover map', 'Open issues', 'Switchboard', 'My return'];
type Change = ResolverPayload<'cover.decide'>['changes'][number];
const isClosed = (a: Absence) => a.status === 'ended' || a.status === 'cancelled' || a.to < today();

export function App() {
  const [demo, setDemo] = useState(() => {
    try {
      return !embedded || localStorage.getItem('locum-site') !== '1';
    } catch {
      return true;
    }
  });
  const [revision, setRevision] = useState(0);
  return (
    <Desk
      key={revision}
      demo={demo}
      reset={(next) => {
        try {
          if (embedded) localStorage.setItem('locum-site', next ? '0' : '1');
        } catch {}
        setDemo(next);
        setRevision((v) => v + 1);
      }}
    />
  );
}

function Desk({ demo, reset }: { demo: boolean; reset: (next: boolean) => void }) {
  const [tab, go] = useState(0);
  const [people, setPeople] = useState<Person[]>(demo ? crew : []);
  const [abs, setAbs] = useState<Absence>();
  const [history, setHistory] = useState<Absence[]>([]);
  const [from, start] = useState(today),
    [to, end] = useState(addDays(today(), 6));
  const [pass, setPass] = useState(true);
  const [base, setBase] = useState<CoverMap>();
  const [changes, change] = useState<Change[]>([]);
  const [topic, pick] = useState<TopicRef>();
  const [day, at] = useState(from);
  const [assign, asAssignment] = useState(true);
  const [custom, setCustom] = useState<string>();
  const [issueKey, setKey] = useState('');
  const [issue, setIssue] = useState<{
    key: string;
    title: string;
    projectKey: string;
    components: string[];
    labels: string[];
  }>();
  const [sheet, showSheet] = useState<'cover' | 'request' | 'map' | 'reset' | 'stop'>();
  const close = () => showSheet(undefined);
  const [settings, configure] = useState(false);
  const [stamp, flash] = useState(0);
  const [lastKey, mark] = useState('');
  const [scope, filter] = useState('All');
  const [saving, review] = useState(false);
  const [edit, setEdit] = useState(false);
  const [selectedEvent, view] = useState<string>();
  const [events, log] = useState<CoverEvent[]>([]);
  const [plan, planFor] = useState<HandoffPlan>();
  const [run, setRun] = useState<TransferRun>();
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [rows, setRows] = useState<ReturnRow[]>([]);
  const [version, setVersion] = useState(0);
  const [ended, stop] = useState(false);
  const [active, activate] = useState(false);
  const [loading, busy] = useState(''),
    [error, fail] = useState('');
  const lock = useRef(false);
  const reviewBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (saving) {
      reviewBox.current?.scrollIntoView({ block: 'nearest' });
      reviewBox.current?.focus({ preventScroll: true });
    }
  }, [saving]);
  useEffect(() => {
    if (base?.people)
      setPeople((prev) => [...new Map([...prev, ...base.people!].map((p) => [p.accountId, p])).values()]);
  }, [base]);
  const me = people[0];
  const name = (id?: string | null) =>
    id ? people.find((p) => p.accountId === id)?.displayName || 'Unknown colleague' : 'Wait for me';

  const valid = !!from && !!to && from <= to && to <= addDays(from, 365);
  const initial = demo && valid ? buildCoverMap(sample(from, to)) : base;
  const map = initial
    ? {
        ...decideCover(initial, changes),
        fallback: changes.some((c) => c.topic === 'other')
          ? changes.find((c) => c.topic === 'other')!.cover
          : initial.fallback,
      }
    : undefined;
  const selected = map?.topics.find((t) => t.ref === topic) ?? (topic === 'other' ? undefined : map?.topics[0]);
  const when = day >= from && day <= to ? day : from;
  const match = map && (issue ? routeItem(map, issue, when) : arrival(map, selected?.ref || 'other', when));
  const text =
    issue?.title ??
    custom ??
    (demo ? questions[selected?.name || ''] : undefined) ??
    'Could you review this before the deadline?';
  const changeTopic = (ref: TopicRef) => {
    if (issue && ref === topic) return;
    pick(ref);
    setIssue(undefined);
    setKey('');
    mark('');
  };
  const setCover = (c: Change) =>
    change((list) => [...list.filter((v) => v.topic !== c.topic || v.from !== c.from), c]);
  const work = plan && rebalance(plan);
  const moving = work?.rows.filter((r) => r.decision.selected && r.decision.to) ?? [];
  const chosen = rows.filter((r) => r.decision.selected && r.proposal === 'give-back').map((r) => r.ref);
  const wait = async (label: string, job: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    busy(label);
    fail('');
    try {
      await job();
    } catch (e) {
      fail((e as Error).message || 'The site did not respond. Try again.');
    } finally {
      lock.current = false;
      busy('');
    }
  };
  const loadLog = async (id: string) => log(await call('cover.events', { absenceId: id }));
  const loadReturn = async (id: string, preserve = false) => {
    const pad = await call('return.compute', { absenceId: id });
    log(pad.coverEvents);
    setRows(
      preserve
        ? pad.rows.map((r) => ({
            ...r,
            decision: { selected: chosen.includes(r.ref) && r.proposal === 'give-back' },
          }))
        : pad.rows,
    );
    setVersion(pad.version);
  };
  async function open(a: Absence) {
    setIssue(undefined);
    setKey('');
    view(undefined);
    filter('All');
    configure(false);
    setEdit(false);
    review(false);
    setAbs(a);
    start(a.from);
    end(a.to);
    at(a.from);
    setPass(a.policy.mode === 'reply-and-pass');
    const closed = isClosed(a);
    stop(closed);
    activate(!!a.coverMapVersion && !closed);
    setRun(undefined);
    setTransfers([]);
    setRows([]);
    log([]);
    planFor(undefined);
    change([]);
    setBase(undefined);
    pick(undefined);
    go(closed ? 3 : a.coverMapVersion ? 2 : 0);
    if (closed) {
      await loadReturn(a.id);
      if (a.coverMapVersion) setBase(await call('cover.get', { absenceId: a.id }));
      return;
    }
    if (a.coverMapVersion) await loadLog(a.id);
    try {
      setBase(await call('cover.get', { absenceId: a.id }));
    } catch (e) {
      if (a.coverMapVersion) throw e;
    }
  }
  async function site() {
    const b = await call('board.get', { from: today(), weeks: 4 });
    setPeople(b.people);
    setHistory(b.absences);
    const current =
      b.absences.find((a) => !isClosed(a) && a.coverMapVersion) || b.absences.find((a) => !isClosed(a));
    if (current) await open(current);
  }
  useEffect(() => {
    if (!demo) void wait('Opening your desk…', site);
  }, []);
  useEffect(() => {
    if (demo || !active || !abs || tab !== 2) return;
    let gone = false,
      reading = false;
    const t = setInterval(async () => {
      if (reading || lock.current || document.hidden) return;
      reading = true;
      try {
        const list = await call('cover.events', { absenceId: abs.id });
        if (!gone) log(list);
      } catch {
        if (!gone) fail('Could not refresh arrivals. Use Refresh to try again.');
      } finally {
        reading = false;
      }
    }, 10000);
    return () => {
      gone = true;
      clearInterval(t);
    };
  }, [demo, active, abs, tab]);
  function compute() {
    void wait('Checking history and availability…', async () => {
      const a = await call('absence.save', {
        id: abs?.id,
        accountId: me.accountId,
        from,
        to,
        policy: policy(pass),
        kind: 'other',
        source: 'locum',
      });
      setIssue(undefined);
      setKey('');
      setAbs(a);
      setHistory([a, ...history.filter((h) => h.id !== abs?.id && h.id !== a.id)]);
      setBase(await call('cover.compute', { absenceId: a.id }));
      change([]);
      pick(undefined);
      configure(false);
    });
  }
  function confirm() {
    void wait('Saving cover…', async () => {
      if (!demo && abs && map) {
        const res = await call('cover.decide', { absenceId: abs.id, version: map.version, changes });
        const saved: Absence = {
          ...abs,
          coverMapVersion: res.version,
          status: abs.from <= today() ? 'active' : 'planned',
        };
        setAbs(saved);
        setHistory([saved, ...history.filter((r) => r.id !== saved.id)]);
        setBase({ ...map, version: res.version });
        change([]);
      }
      activate(true);
      setEdit(false);
      review(false);
      go(2);
      window.scrollTo(0, 0);
    });
  }
  function send() {
    if (!demo || !match || !map) return;
    const id = String(900 + events.length);
    const now = new Date().toISOString();
    const ref = ('jira:issue:' + id) as ItemRef;
    const routed = !!match.cover && pass;
    const ev: CoverEvent = {
      id,
      absenceId: 'sample',
      absent: 'anna',
      receivedAt: now,
      eventAt: now,
      latencyMs: 0,
      trigger: assign ? 'assigned' : 'mentioned-comment',
      source: { ref, threadRef: ref, url: '', title: text, excerpt: match.topicName },
      cover: match.cover,
      topic: match.topic,
      result: routed ? 'routed' : 'replied',
      actions: [{ kind: 'reply', status: 'ok', after: reply }],
    };
    if (routed) ev.actions.push({ kind: assign ? 'assign' : 'watch', status: 'ok' });
    log([ev, ...events]);
    filter('All');
    mark([match.topic, match.cover, text, assign, pass, when].join('/'));
    const item = {
      ...sample(from, to).openWork[0],
      ref,
      key: 'OPS-' + id,
      title: text,
      excerpt: '',
      components: [match.topicName],
    };
    setRows([returnRow(item, routed && assign ? match.cover : null, 'live'), ...rows]);
    flash((v) => v + 1);
    view(id);
    activate(true);
  }
  function leave() {
    void wait('Closing your desk…', async () => {
      if (!demo && abs) {
        const closed = await call('absence.cancel', { absenceId: abs.id });
        if (!active) {
          reset(false);
          return;
        }
        setAbs(closed);
        setHistory([closed, ...history.filter((a) => a.id !== closed.id)]);
      }
      stop(true);
      activate(false);
      go(3);
      if (!demo && abs) await loadReturn(abs.id, tab === 3 && rows.length > 0);
    });
  }
  const show = (n: number) => {
    review(false);
    configure(false);
    go(n);
    fail('');
    window.scrollTo(0, 0);
    if (n === 1 && !plan)
      void wait('Checking open issues…', async () =>
        planFor(
          demo ? samplePlan(from, to) : await call('plan.compute', { absenceId: abs!.id, scope: ['issue'] }),
        ),
      );
    if (!demo && abs && n === 2) void wait('Refreshing…', () => loadLog(abs.id));
    if (!demo && abs && n === 3)
      void wait('Checking current owners…', () => loadReturn(abs.id, rows.length > 0));
  };
  async function track(r: TransferRun, back: boolean) {
    setRun(r);
    setTransfers([]);
    for (let i = 0; i < 20; i++) {
      const status = await call('transfer.status', { runId: r.id });
      setRun(status.run);
      setTransfers(status.transfers);
      if (status.run.finishedAt) {
        if (back) await loadReturn(abs!.id);
        return;
      }
      await new Promise((res) => setTimeout(res, 1500));
    }
    fail('The transfer is still running. Check its status again shortly.');
  }
  function apply() {
    if (!plan) return;
    void wait('Transferring issues…', async () => {
      if (demo) {
        setRows([
          ...rows,
          ...moving.map((r, i) => returnRow(r.item, r.decision.to, 'hand-off', moving.length > 1 && i === 0)),
        ]);
        planFor({ ...plan, status: 'applied' });
        go(3);
        return;
      }
      const v = await call('plan.decide', {
        planId: plan.id,
        version: plan.version,
        changes: plan.rows.map(({ rowId, decision }) => ({
          rowId,
          to: decision.to,
          selected: decision.selected,
        })),
      });
      planFor({ ...plan, version: v.version });
      await track(await call('transfer.apply', { planId: plan.id, version: v.version }), false);
    });
  }
  function giveBack() {
    void wait('Returning issues…', async () => {
      if (demo)
        setRows(
          rows.map((r) =>
            chosen.includes(r.ref)
              ? {
                  ...r,
                  item: { ...r.item, owner: 'anna', status: 'Back with you' },
                  decision: { selected: false },
                  proposal: 'keep-with-cover',
                }
              : r,
          ),
        );
      else await track(await call('return.apply', { absenceId: abs!.id, version, rowIds: chosen }), true);
    });
  }
  const eligible = people.filter((p) => p !== me && p.active);
  const picker = (
    label: string,
    id: string | null,
    onPick: (id: string | null) => void,
    ids = eligible.map((p) => p.accountId),
    disabled = false,
  ) => {
    const options = [...new Set([...(id ? [id] : []), ...ids])];
    return (
      <div className="pick">
        {id ? <Portrait size={30} id={id} name={name(id)} /> : <Icon name="held" />}
        <select
          aria-label={label}
          value={id || ''}
          disabled={disabled || !!loading}
          onChange={(e) => onPick(e.target.value || null)}
        >
          {options.map((x) => (
            <option key={x} value={x}>
              {name(x)}
            </option>
          ))}
          <option value="">Wait for me</option>
        </select>
      </div>
    );
  };
  const dayRoutes = map
    ? [
        ...map.assignments.filter((a) => a.from <= when && a.to >= when),
        {
          topic: 'other' as const,
          topicName: 'Other work',
          from,
          to,
          cover: map.fallback,
          evidence: [],
          runnersUp: [],
          changedByUser: false,
          text: 'For requests outside these topics',
        },
      ]
    : [];
  const isLive = active && !demo && !ended;
  const canEdit = !ended && (!isLive || edit);
  const testIssue = () =>
    void wait('Reading issue details…', async () => {
      const item = await call('issue.preview', { key: issueKey.trim() });
      mark('');
      setIssue(item);
      pick(resolveTopic(item, map!.topics));
    });
  const dates = (
    <div className="datebox">
      <div className="period">
        <div className="recipient">
          <Icon name="out" size={20} />
          Away
        </div>
        <span aria-hidden="true" className="period-wire" />
        <div className="recipient" aria-live="polite">
          <Icon name="back" size={20} />
          {valid ? 'Back on ' + dayLabel(backOnDate(to)) : 'Check dates'}
        </div>
      </div>
      <div className="config">
        <label>
          First day out
          <input
            type="date"
            disabled={isLive || ended || !!loading}
            min={today()}
            value={from}
            onChange={(e) => {
              start(e.target.value);
              at(e.target.value);
              setBase(undefined);
              change([]);
              if (plan?.status !== 'applied') planFor(undefined);
            }}
          />
        </label>
        <label>
          Last day out
          <input
            type="date"
            disabled={isLive || ended || !!loading}
            min={from}
            value={to}
            onChange={(e) => {
              end(e.target.value);
              setBase(undefined);
              change([]);
              if (plan?.status !== 'applied') planFor(undefined);
            }}
          />
        </label>
        <label>
          On arrival
          <select
            disabled={isLive || ended || !!loading}
            value={pass ? 'pass' : 'reply'}
            onChange={(e) => {
              setPass(e.target.value === 'pass');
              setBase(undefined);
            }}
          >
            <option value="pass">Reply and pass on</option>
            <option value="reply">Reply only</option>
          </select>
        </label>
        {demo ? (
          <Button disabled={!valid} onClick={() => configure(false)}>
            Done
          </Button>
        ) : (
          !isLive &&
          !ended && (
            <Button variant="primary" disabled={!valid || !!loading || from < today()} onClick={compute}>
              Find my stand-ins
            </Button>
          )
        )}
      </div>
      {!valid ? (
        <p role="alert">Choose an end date on or after the first day, within a year.</p>
      ) : (
        <small>
          Dates include both days in UTC.{' '}
          {pass
            ? 'Assignments move to your stand-in. Mentions add a watcher.'
            : 'A reply mentions the stand-in. Ownership stays unchanged.'}{' '}
          Approval rights stay unchanged.
        </small>
      )}
    </div>
  );
  const route = dayRoutes.find((a) => a.topic === match?.topic);
  const reply =
    match && me
      ? replyText({
          absentName: me.displayName,
          backOn: dayLabel(backOnDate(to)),
          topicName: match.topic === 'other' ? issue?.projectKey || 'other work' : match.topicName,
          did: !match.cover
            ? match.held
              ? 'held'
              : 'gap'
            : !pass || match.topic.startsWith('space:') || match.topic.startsWith('approvals:')
              ? 'notified'
              : assign
                ? 'assigned'
                : 'watching',
          item: assign ? 'issue' : 'mention',
          cover: match.cover ? { accountId: match.cover, name: name(match.cover) } : undefined,
        })
      : '';
  const hasArrived = !!(
    match &&
    stamp &&
    lastKey === [match.topic, match.cover, text, assign, pass, when].join('/')
  );
  const outcomeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (hasArrived)
      outcomeRef.current?.scrollIntoView({
        block: 'nearest',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      });
  }, [stamp]);
  const routeKey = [match?.topic, match?.cover, stamp, assign, when, pass, issue?.key].join('/');
  const recipients = map && route && me && (
    <Circuit
      routes={dayRoutes}
      route={route}
      name={name(route.cover)}
      stamp={routeKey}
      arrived={hasArrived}
      editable={canEdit}
      choose={changeTopic}
      inspect={() => showSheet('cover')}
    >
      <div className="line">
        <div className="recipient">
          <Portrait id={me.accountId} name={me.displayName} size={48} />
          <div>
            <b>{me.displayName}</b>
            <small>Out of office</small>
          </div>
        </div>
        <button className="edit-note" onClick={() => showSheet('request')} aria-label="Edit request">
          <Icon name="approve" size={20} />
        </button>
      </div>
      {demo || issue ? (
        <button className="question" onClick={() => showSheet('request')} key={route.topic}>
          {text || 'Write a request'}
        </button>
      ) : (
        <form
          className="lookup"
          onSubmit={(e) => {
            e.preventDefault();
            if (issueKey.trim()) testIssue();
          }}
        >
          <label>
            Preview a Jira issue
            <input
              aria-label="Jira issue key"
              placeholder="e.g. FIN-3"
              value={issueKey}
              disabled={!!loading}
              onChange={(e) => setKey(e.target.value)}
            />
          </label>
          <button type="submit" disabled={!issueKey.trim() || !!loading}>
            Load
          </button>
        </form>
      )}
      <div className="kind">
        {[true, false].map((x) => (
          <button key={String(x)} aria-pressed={x === assign} onClick={() => asAssignment(x)}>
            <Icon name={x ? 'together' : 'mention'} />
            {x ? 'Assignment' : 'Mention'}
          </button>
        ))}
      </div>
      {demo && !ended && (
        <Button wide variant="primary" disabled={!text.trim()} onClick={send}>
          {hasArrived ? 'Send another test' : 'Send test request'}
        </Button>
      )}
      {!demo && (
        <small>
          {issue?.key || 'Preview only'} on {dayLabel(when)}
        </small>
      )}
    </Circuit>
  );
  const summary = map && (
    <div className="coverage">
      {[...map.assignments, ...dayRoutes.filter((a) => a.topic === 'other')].map((a) => (
        <div className="line" key={a.topic + a.from}>
          <div>
            {sheet === 'map' ? (
              <button
                className="choose-topic"
                onClick={() => {
                  changeTopic(a.topic);
                  at(a.from);
                  close();
                }}
              >
                {a.topicName}
              </button>
            ) : (
              <b>{a.topicName}</b>
            )}
            {(a.from !== from || a.to !== to) && <small>{rangeLabel(a.from, a.to)}</small>}
          </div>
          <span className="recipient">
            {a.cover && <Portrait id={a.cover} name={name(a.cover)} size={36} />}
            {name(a.cover)}
          </span>
        </div>
      ))}
    </div>
  );
  const modals = sheet && (
    <Sheet
      close={close}
      title={
        {
          request: 'Test request',
          cover: route?.topicName || 'Stand-in',
          map: 'All routes',
          reset: 'Reset the sample?',
          stop: active ? 'Stop live routing?' : 'Discard this draft?',
        }[sheet]
      }
    >
      {sheet === 'cover' && route && (
        <>
          <div className="recipient">
            {route.cover ? (
              <Portrait id={route.cover} name={name(route.cover)} size={64} />
            ) : (
              <Icon name="ramp" size={20} />
            )}
            <div>
              <b>{name(route.cover)}</b>
              <small>{rangeLabel(route.from, route.to)}</small>
            </div>
          </div>
          <p>{route.text || (route.cover ? 'You chose this stand-in.' : 'This work stays with you.')}</p>
          {canEdit && (
            <div className="alternatives">
              {(route.topic === 'other'
                ? eligible.map((p) => p.accountId)
                : route.runnersUp.filter((c) => !c.excluded).map((c) => c.accountId)
              )
                .filter((id) => id !== route.cover)
                .concat(route.cover ? [''] : [])
                .map((id) => {
                  const c = route.runnersUp.find((r) => r.accountId === id);
                  return (
                    <button
                      key={id}
                      onClick={() => {
                        setCover({ topic: route.topic, from: route.from, to: route.to, cover: id || null });
                        mark('');
                        close();
                      }}
                    >
                      {id ? <Portrait id={id} name={name(id)} size={42} /> : <Icon name="ramp" size={20} />}
                      <span>
                        {name(id)}
                        {c?.evidence[0] && <small>{c.evidence[0].phrase}</small>}
                      </span>
                    </button>
                  );
                })}
            </div>
          )}
          {route.runnersUp.some((c) => c.excluded) && (
            <details>
              <summary>Unavailable</summary>
              {route.runnersUp
                .filter((c) => c.excluded)
                .map((c) => (
                  <p key={c.accountId}>
                    {name(c.accountId)} ({c.excluded?.detail})
                  </p>
                ))}
            </details>
          )}
        </>
      )}
      {sheet === 'request' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            at(String(data.get('day')));
            if (demo) setCustom(String(data.get('request')).trim());
            mark('');
            close();
          }}
        >
          {demo && (
            <label>
              Request text
              <textarea defaultValue={text} name="request" maxLength={180} rows={4} required />
            </label>
          )}
          <label>
            Arrival date
            <input
              aria-label="Test day"
              type="date"
              name="day"
              defaultValue={when}
              min={from}
              max={to}
              required
            />
          </label>
          <button className="confirm" type="submit">
            {demo ? 'Use request' : 'Use date'}
          </button>
          {!demo && issue && (
            <Button
              type="button"
              onClick={() => {
                setIssue(undefined);
                setKey('');
                close();
              }}
            >
              Change issue
            </Button>
          )}
        </form>
      )}
      {sheet === 'map' && map && (
        <>
          {summary}
          <details>
            <summary>How picks work</summary>
            <p>
              Locum checks recent work, shared projects and deadlines. Work only you know can wait for your
              return.
            </p>
            <p>
              {map.health.historyItems}{' '}
              {demo
                ? 'sample records. No messages leave this page.'
                : 'records. Teamwork Graph ' +
                  map.health.teamworkGraph +
                  '. Confluence ' +
                  map.health.confluence +
                  '.'}
            </p>
            {map.health.notes.map((t) => (
              <p key={t}>{t}</p>
            ))}
          </details>
        </>
      )}
      {sheet === 'reset' && <p>Your test requests and sample changes will be cleared.</p>}
      {sheet === 'stop' && (
        <p>
          {active
            ? 'New requests will stop routing. Review existing assignments on My return.'
            : 'Your saved dates and choices will be removed.'}
        </p>
      )}
      {(sheet === 'reset' || sheet === 'stop') && (
        <div className="line">
          <Button onClick={close}>Cancel</Button>
          <Button
            variant="primary"
            onClick={() => {
              close();
              if (sheet === 'reset') reset(true);
              else leave();
            }}
          >
            {sheet === 'reset' ? 'Reset sample' : active ? 'Stop routing' : 'Discard draft'}
          </Button>
        </div>
      )}
    </Sheet>
  );
  const allEvents = events.filter(
    (e) =>
      scope === 'All' ||
      (scope === 'Needs review'
        ? !e.cover || e.result === 'failed'
        : scope === 'Mentions'
          ? e.trigger.includes('mention')
          : e.trigger === 'assigned'),
  );
  const actionName = (e: CoverEvent) => {
    if (e.result === 'failed') return 'Needs review';
    if (e.result === 'undone') return 'Undone';
    if (e.result === 'skipped') return 'Skipped';
    if (e.actions.some((a) => a.kind === 'assign' && a.status === 'ok')) return 'Assigned to';
    if (e.actions.some((a) => a.kind === 'watch' && a.status === 'ok')) return 'Watching';
    return e.cover ? 'Reply only' : 'With you';
  };
  const detail = allEvents.find((e) => e.id === selectedEvent) ?? allEvents[0];
  const result = route && (hasArrived || !demo) && (
    <div className="outcome" ref={outcomeRef} key={routeKey} role="status">
      <Icon name="ask" size={20} />
      <div>
        <b>{demo ? 'Test reply' : 'Reply preview'}</b>
        <p>{reply}</p>
      </div>
      {demo && <Button onClick={() => show(2)}>View arrivals</Button>}
    </div>
  );
  return (
    <div className="lc-root desk">
      <aside className="rail">
        <img className="wordmark" src={logo} alt="Locum" />
        <nav>
          {tabs.map((t, i) => (
            <button
              key={t}
              aria-current={i === tab ? 'page' : undefined}
              disabled={
                !!loading ||
                (!demo && ended && i === 0 && !base) ||
                (i === 1 && (ended || !valid || (!demo && !active))) ||
                (i > 1 && !demo && !active && !ended)
              }
              onClick={() => show(i)}
            >
              <Icon size={20} name={(['routed', 'similar', 'arrived', 'back'] as const)[i]} />
              <span>{t}</span>
              {i === 2 && events.length > 0 && <b>{events.length}</b>}
            </button>
          ))}
        </nav>
        <div className="railfoot">
          {embedded && (
            <button className="flip" disabled={!!loading} onClick={() => reset(!demo)}>
              {demo ? 'Use my Jira' : 'Try sample'} <Icon name="routed" />
            </button>
          )}
          {!demo && (
            <Button
              compact
              icon="ask"
              onClick={() =>
                void wait('Opening Rovo…', async () => {
                  if ((await askLocum('Who covers my work today?')) !== 'opened')
                    throw Error('Rovo is unavailable. Check your cover map here.');
                })
              }
            >
              Ask Locum
            </Button>
          )}
          {demo && <span>Sample team</span>}
          {demo && (
            <button
              className="reset"
              aria-label="Reset"
              title="Reset sample"
              disabled={!!loading}
              onClick={() =>
                stamp || changes.length || plan || custom || ended ? showSheet('reset') : reset(true)
              }
            >
              <Icon name="retry" size={20} />
            </button>
          )}
        </div>
      </aside>
      <main>
        {modals}
        {!demo && (
          <div className="top line">
            <div className="line intro">
              <b>{me?.displayName || 'My Jira'}</b>
              <span>
                {edit && changes.length
                  ? 'Unsaved edits'
                  : active
                    ? from > today()
                      ? 'Cover scheduled'
                      : 'Live cover confirmed'
                    : ended
                      ? 'Cover ended'
                      : 'Private draft'}
              </span>
            </div>
            <div className="line">
              {!demo && history.some((a) => a.id !== abs?.id) && (
                <select
                  aria-label="Saved absences"
                  value={abs?.id || ''}
                  disabled={!!loading}
                  onChange={(e) => {
                    const a = history.find((h) => h.id === e.target.value);
                    if (a) void wait('Opening…', () => open(a));
                  }}
                >
                  <option value="">Saved absences</option>
                  {history.map((a) => (
                    <option key={a.id} value={a.id}>
                      {rangeLabel(a.from, a.to)} · {a.status}
                    </option>
                  ))}
                </select>
              )}
              {!demo && ended && (
                <Button compact onClick={() => reset(false)}>
                  Current desk
                </Button>
              )}
            </div>
          </div>
        )}
        <div className="desk-title line">
          <div>
            <h1>
              {
                [
                  map ? 'Who covers for you?' : 'When are you away?',
                  'Hand off open issues',
                  'Switchboard',
                  'While you were out',
                ][tab]
              }
            </h1>
          </div>
          {me && tab === 0 && map && (
            <div className="line map-actions">
              <Button icon="due" aria-expanded={settings} onClick={() => configure(!settings)}>
                {rangeLabel(from, to)}
                <Icon name="chevron" />
              </Button>{' '}
              {!demo &&
                !ended &&
                (isLive && !edit ? (
                  <Button onClick={() => setEdit(true)}>Edit stand-ins</Button>
                ) : (
                  <Button variant="primary" onClick={() => review(true)} disabled={!!loading || saving}>
                    Review live cover
                  </Button>
                ))}
            </div>
          )}
          {tab === 2 && (
            <Button icon={demo ? 'back' : 'retry'} onClick={() => show(demo ? 0 : 2)}>
              {demo ? 'Back to map' : 'Refresh'}
            </Button>
          )}
        </div>
        {error && (
          <div role="alert" className="warning line">
            {error}
            <Button compact onClick={() => fail('')}>
              Dismiss
            </Button>
          </div>
        )}
        {loading && (
          <div role="status" className="waiting">
            {loading}
          </div>
        )}
        {!demo && !me && !loading && (
          <Button onClick={() => void wait('Opening your desk…', site)}>Retry connection</Button>
        )}
        {me && tab === 0 && (
          <>
            {(settings || !map) && dates}
            {map && (
              <>
                <div className="console" data-site={!demo}>
                  {recipients}
                  {result}
                </div>
                <div className="line commands">
                  <div className="tools">
                    <button onClick={() => showSheet('map')}>
                      <Icon name="similar" />
                      All routes{dayRoutes.length > 4 ? ' (' + dayRoutes.length + ')' : ''}
                    </button>
                    <button onClick={() => configure(!settings)}>
                      <Icon name="due" />
                      {pass ? 'Reply and pass on' : 'Reply only'}
                    </button>
                  </div>
                  <div className="line">
                    {isLive && edit && (
                      <Button
                        variant="quiet"
                        onClick={() => {
                          change([]);
                          setEdit(false);
                          review(false);
                        }}
                      >
                        Cancel edits
                      </Button>
                    )}
                    {canEdit && changes.length > 0 && (
                      <Button variant="quiet" onClick={() => change([])}>
                        Restore picks
                      </Button>
                    )}
                    {demo && !ended && (
                      <Button icon="similar" onClick={() => show(1)}>
                        Review open issues
                      </Button>
                    )}
                  </div>
                </div>
                {saving && (
                  <div ref={reviewBox} tabIndex={-1} className="plain">
                    <b>Switch on for {rangeLabel(from, to)} UTC?</b>
                    {summary}
                    <p>
                      Locum can post replies in Jira and Confluence during these dates.{' '}
                      {pass
                        ? 'New Jira assignments move and mentions add watchers.'
                        : 'Only replies will be posted.'}{' '}
                      Approvers stay unchanged.
                    </p>
                    <div className="line">
                      <Button onClick={() => review(false)}>Cancel</Button>
                      <Button variant="primary" disabled={!!loading} onClick={confirm}>
                        Confirm live cover
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}
        {tab === 2 && (
          <section>
            {events.length > 0 && (
              <div className="filters">
                {['All', 'Assignments', 'Mentions', 'Needs review'].map((x) => (
                  <button key={x} onClick={() => filter(x)} aria-pressed={scope === x}>
                    {x}
                  </button>
                ))}
              </div>
            )}
            {detail ? (
              <div className="feed">
                <div>
                  {allEvents.map((e) => (
                    <button
                      className="message"
                      key={e.id}
                      aria-pressed={e.id === detail.id}
                      onClick={() => {
                        view(e.id);
                        if (window.matchMedia('(max-width: 760px)').matches)
                          requestAnimationFrame(() =>
                            document.querySelector('.memo')?.scrollIntoView({ block: 'nearest' }),
                          );
                      }}
                    >
                      <Portrait id={e.cover || me.accountId} name={name(e.cover) || me.displayName} size={46} />
                      <div>
                        <small>
                          {e.result === 'failed'
                            ? 'Needs review'
                            : e.result === 'undone'
                              ? 'Undone'
                              : catchLabel(e.trigger)}{' '}
                          · {name(e.cover)}
                        </small>
                        <strong>{e.source.title}</strong>
                      </div>
                      <Icon name="routed" />
                    </button>
                  ))}
                </div>
                <article className="memo" key={detail.id}>
                  <small>
                    {new Date(detail.receivedAt).toLocaleString('en-GB', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </small>
                  <h2>{detail.source.title}</h2>
                  <div className="receipt">
                    <Portrait id={me.accountId} name={me.displayName} size={42} />
                    <span className="trace" aria-hidden>
                      <Icon name="routed" size={20} />
                    </span>
                    {detail.cover ? (
                      <Portrait id={detail.cover} name={name(detail.cover)} size={64} />
                    ) : (
                      <Icon name="ramp" size={20} />
                    )}
                    <div>
                      <small>{actionName(detail)}</small>
                      <b>{detail.cover ? name(detail.cover) : me.displayName}</b>
                    </div>
                  </div>
                  {detail.error && <p role="alert">{detail.error}</p>}
                  <details className="proof" open={detail.result === 'failed'}>
                    <summary>Thread details</summary>
                    {detail.actions.map((a, i) => (
                      <p key={i}>
                        <Icon name={a.status === 'ok' ? 'check' : 'ramp'} />
                        {
                          {
                            reply: 'Thread reply',
                            assign: 'Reassignment',
                            watch: 'Watcher',
                            'add-approver': 'Approver',
                          }[a.kind]
                        }{' '}
                        {a.status === 'ok' ? 'confirmed' : a.status} {a.detail}
                      </p>
                    ))}
                    {detail.actions
                      .filter((a) => a.kind === 'reply' && a.status === 'ok' && typeof a.after === 'string')
                      .map((a, i) => (
                        <blockquote key={i}>{a.after}</blockquote>
                      ))}
                  </details>
                  {!demo && (
                    <div className="line">
                      <Button compact icon="external" onClick={() => openInJira(detail.source.url)}>
                        Open thread
                      </Button>
                      {detail.result !== 'undone' && detail.actions.some((a) => a.status === 'ok') && (
                        <Button
                          compact
                          variant="quiet"
                          disabled={!!loading}
                          onClick={() =>
                            void wait('Undoing…', async () => {
                              const u = await call('cover.undo', { eventId: detail.id });
                              log(events.map((x) => (x.id === detail.id ? u : x)));
                              if (u.undo?.result === 'failed')
                                fail(u.undo.detail || 'Could not undo this arrival.');
                            })
                          }
                        >
                          Undo actions
                        </Button>
                      )}
                    </div>
                  )}
                </article>
              </div>
            ) : (
              <div className="plain">
                {events.length
                  ? 'No arrivals match this filter.'
                  : demo
                    ? 'Send a test request to see it here.'
                    : 'Ask a colleague to mention you on a test issue during your absence. Locum replies once per thread.'}
              </div>
            )}
          </section>
        )}
        {tab === 1 && plan && <Handoff {...{ demo, plan, planFor, name, loading, run, apply, picker }} />}
        {tab === 3 && (
          <Returns {...{ demo, rows, setRows, name, loading, ended, leave, giveBack, myId: me?.accountId }} />
        )}

        {run && (tab === 1 || tab === 3) && (
          <div className="plain" role="status">
            <b>{run.finishedAt ? 'Transfer results' : 'Transfer in progress'}</b>
            {transfers.map((t) => (
              <p key={t.id}>
                {plan?.rows.find((r) => r.rowId === t.rowId)?.item.key || t.rowId} · {t.status}{' '}
                {t.error?.message}
                {t.error?.retryable && (
                  <Button
                    compact
                    disabled={!!loading}
                    onClick={() =>
                      void wait('Retrying…', async () =>
                        track(await call('transfer.retry', { runId: run.id, rowIds: [t.rowId] }), ended),
                      )
                    }
                  >
                    Retry
                  </Button>
                )}
              </p>
            ))}
            {!run.finishedAt && (
              <Button
                disabled={!!loading}
                onClick={() => void wait('Checking status…', () => track(run, ended))}
              >
                Check status
              </Button>
            )}
          </div>
        )}
        {abs && !ended && tab !== 3 && (
          <div className="actions line">
            <Button disabled={!!loading} variant="quiet" onClick={() => showSheet('stop')}>
              {active ? 'Stop live routing' : 'Discard draft'}
            </Button>
          </div>
        )}
      </main>
    </div>
  );
}
