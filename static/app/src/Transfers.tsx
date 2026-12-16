import React, { useState } from 'react';
import type { HandoffPlan, ReturnRow, TransferRun, WorkItem } from '@shared/types';
import { dayLabel, rebalance, sentence } from '@shared/engine';
import { Button, Icon } from './kit';
import { Choice } from './Choice';
import { Portrait } from './Portrait';
import { openInJira } from './bridge/api';

import './transfers.css';
function exportLog(rows: string[][]) {
  const cell = (v: string) => '"' + (/^[\s=+@-]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"';
  const blob = new Blob(['\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n')], {
    type: 'text/csv;charset=utf-8',
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'locum-return.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

type Common = { demo: boolean; name: (id?: string | null) => string; loading: string };
type Outgoing = Common & {
  plan: HandoffPlan;
  planFor: (plan: HandoffPlan) => void;
  run?: TransferRun;
  apply: () => void;
};
type Incoming = Common & {
  myId?: string;
  rows: ReturnRow[];
  setRows: (rows: ReturnRow[]) => void;
  ended: boolean;
  leave: () => void;
  giveBack: () => void;
};

function IssueKey({ item, demo }: { item: WorkItem; demo: boolean }) {
  const label = item.key || item.ref;
  return !demo && item.url ? (
    <button
      type="button"
      className="tr-key"
      aria-label={'Open issue ' + label}
      onClick={() => openInJira(item.url)}
    >
      {label}
      <Icon name="external" />
    </button>
  ) : (
    <span className="tr-key">{label}</span>
  );
}

function Tick({
  checked,
  disabled,
  label,
  toggle,
}: {
  checked: boolean;
  disabled: boolean;
  label: string;
  toggle: (value: boolean) => void;
}) {
  return (
    <label className="tr-tick">
      <input
        type="checkbox"
        checked={checked}
        aria-label={label}
        disabled={disabled}
        onChange={(e) => toggle(e.target.checked)}
      />
      <span>
        <Icon name="check" />
      </span>
    </label>
  );
}

function Progress({ run }: { run: TransferRun }) {
  const { counts } = run;
  const failed = counts.failed + counts.mismatch + counts.manual;
  const total = Object.values(counts).reduce((n, v) => n + v, 0);
  return (
    <div className="tr-progress" role="status">
      <strong>
        {counts.verified} of {total} verified in Jira
      </strong>
      <progress max={Math.max(1, total)} value={counts.verified + failed} aria-label="Issues checked" />
      {failed > 0 && <span>Review {failed} in the transfer results below.</span>}
    </div>
  );
}

export function Handoff({ demo, plan, planFor, name, loading, run, apply }: Outgoing) {
  const [focus, setFocus] = useState('');
  const [carried, carry] = useState<WorkItem['ref']>();
  const [preview, projected] = useState<{ rowId: WorkItem['ref']; to: string | null }>();
  const work = rebalance(plan);
  const moving = work.rows.find((r) => r.rowId === carried);
  const release = () => {
    carry(undefined);
    projected(undefined);
  };
  const projectedWork = preview ? rebalance(plan, [{ ...preview, selected: !!preview.to }]) : work;
  const selected = work.rows.filter((r) => r.decision.selected && r.decision.to);
  const readonly = !!run || plan.status !== 'draft';
  const frozen = readonly || !!loading;
  const adjust = (rowId: WorkItem['ref'], to: string | null, selected: boolean) =>
    planFor({ ...plan, rows: rebalance(plan, [{ rowId, to, selected }]).rows });
  const loads = Object.values(projectedWork.loads);
  const peak = Math.max(1, ...loads.map((l) => l.items.length));
  const heavy = new Set(projectedWork.warnings.filter((w) => w.kind === 'heavy').map((w) => w.accountId));
  const changed = work.rows.some((r) => r.decision.changedByUser || r.decision.selected !== !!r.proposal.to);
  const incomplete = !demo && plan.health.notes.some((n) => n.startsWith('Open Jira work'));
  if (!work.rows.length)
    return (
      <div className="tr-empty">
        <Icon name="arrived" size={20} />
        <strong>
          {incomplete ? 'Jira could not confirm your open issues' : 'No open issues to hand off'}
        </strong>
        <span>
          {incomplete ? 'Refresh your desk to check again.' : 'New assignments still follow your cover map.'}
        </span>
      </div>
    );
  return (
    <section className="tr-shell" aria-label="Issue handoff">
      <div className="tr-layout">
        <div className="tr-list">
          <div className="tr-toolbar">
            <strong aria-live="polite">
              {selected.length} of {work.rows.length} selected
            </strong>
            {!readonly && !changed && <small className="tr-hint">Drag an issue to a stand-in</small>}
            {!readonly && changed && (
              <button
                type="button"
                className="tr-text"
                disabled={!!loading}
                onClick={() =>
                  planFor({
                    ...plan,
                    rows: rebalance(
                      plan,
                      work.rows.map((r) => ({
                        rowId: r.rowId,
                        to: r.proposal.to,
                        selected: !!r.proposal.to,
                      })),
                    ).rows,
                  })
                }
              >
                <Icon name="retry" />
                Restore picks
              </button>
            )}
          </div>
          {incomplete && <p>Jira could not confirm all open issues. Check workloads before handing off.</p>}
          {work.rows.length >= 100 && (
            <p>Review this batch first. Refresh your desk after handing off to find more issues.</p>
          )}
          {work.rows.map((row) => {
            const {
              item,
              rowId,
              decision: { selected: picked, to },
            } = row;
            const evidence = work.picks[rowId].evidence;
            const reasons = evidence.filter((e) => e.phrase);
            const match = picked && to;
            const title = item.key || item.title;
            const reason =
              !picked && to
                ? 'Stays with you unless selected'
                : sentence(reasons[0]?.phrase || 'Stays with you');
            return (
              <article
                className="tr-slip"
                key={rowId}
                data-selected={!!match}
                data-match={!!focus && match === focus}
                draggable={!frozen && row.candidates.some((c) => !c.excluded)}
                data-moving={rowId === carried}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('application/x-locum-row', rowId);
                  carry(rowId);
                }}
                onDragEnd={release}
              >
                <Tick
                  checked={!!match}
                  disabled={frozen || !to}
                  label={'Move ' + title}
                  toggle={(on) => adjust(rowId, to, on)}
                />
                <div className="tr-copy">
                  <div className="tr-meta">
                    <IssueKey item={item} demo={demo} />
                    {item.due && (
                      <span>
                        <Icon name="due" />
                        {dayLabel(item.due)}
                      </span>
                    )}
                  </div>
                  <details className="tr-reason">
                    <summary aria-label={'Details for ' + title}>
                      <span>{item.title}</span>
                      <Icon name="chevron" />
                    </summary>
                    <div className="tr-facts">
                      {item.excerpt && <p>{item.excerpt}</p>}
                      <p>{reason}</p>
                      {reasons.slice(!picked && to ? 0 : 1).map((e, i) => (
                        <p key={i}>{sentence(e.phrase)}</p>
                      ))}
                      {!to && (
                        <p>
                          {row.candidates.some((c) => !c.excluded)
                            ? 'Choose a stand-in to include this issue.'
                            : 'No eligible stand-in was found for this issue.'}
                        </p>
                      )}
                      {row.candidates
                        .filter((c) => c.excluded)
                        .map((c) => (
                          <p key={c.accountId}>
                            {name(c.accountId)} ({c.excluded!.detail})
                          </p>
                        ))}
                      {reasons.length < 2 && to && (
                        <p>
                          {name(to)} would have {work.loads[to]?.dueThisWeek ?? 0} due this week.
                        </p>
                      )}
                    </div>
                  </details>
                </div>
                <div className="tr-destination">
                  {match && (
                    <span className="route-tail" aria-hidden>
                      <Icon name="routed" size={20} />
                    </span>
                  )}
                  <Choice
                    label={'Assign ' + title}
                    value={to || ''}
                    disabled={frozen}
                    people
                    options={[
                      ...row.candidates.map((c) => {
                        const current = work.loads[c.accountId]?.items.length ?? 0;
                        const after = current + (match === c.accountId ? 0 : 1);
                        const similar = c.evidence.find((e) => e.kind === 'similar-work')?.value;
                        return {
                          id: c.accountId,
                          name: name(c.accountId),
                          disabled: !!c.excluded,
                          detail:
                            c.excluded?.detail ||
                            [
                              typeof similar === 'number' ? similar + ' similar' : '',
                              after + ' open after handoff',
                            ]
                              .filter(Boolean)
                              .join(' · '),
                        };
                      }),
                      { id: '', name: 'Wait for me', detail: 'Keep this issue with you' },
                    ]}
                    change={(id) => adjust(rowId, id || null, !!id)}
                    preview={(o) => projected(o ? { rowId, to: o.id || null } : undefined)}
                  />
                </div>
              </article>
            );
          })}
        </div>
        <aside className="tr-load">
          <div className="tr-load-head">
            <h2>
              {preview
                ? 'If you choose ' + (preview.to ? name(preview.to).split(' ')[0] : 'to wait')
                : 'After handoff'}
            </h2>
            <div className="tr-legend">
              <span>Open issues</span>
              <span>From you</span>
            </div>
          </div>
          <div className="tr-people">
            {!loads.length && <p>No eligible colleagues in your Jira projects.</p>}
            {loads.map((l) => {
              const added = l.items.filter((i) => i.fromThisPlan).length;
              const existing = l.items.length - added;
              const chosen = focus === l.accountId;
              const who = name(l.accountId);
              const allowed = moving?.candidates.some((c) => !c.excluded && c.accountId === l.accountId);
              const assigned = projectedWork.rows.filter(
                (r) => r.decision.selected && r.decision.to === l.accountId,
              );
              return (
                <button
                  key={l.accountId}
                  className="tr-person"
                  type="button"
                  aria-pressed={chosen}
                  data-preview={preview?.to === l.accountId}
                  data-accepts={allowed}
                  onDragOver={(e) => {
                    if (!moving || !allowed || frozen) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (preview?.to !== l.accountId) projected({ rowId: moving.rowId, to: l.accountId });
                  }}
                  onDragLeave={(e) => {
                    if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))
                      projected(undefined);
                  }}
                  onDrop={(e) => {
                    if (!moving || !allowed || frozen) return;
                    e.preventDefault();
                    adjust(moving.rowId, l.accountId, true);
                    release();
                  }}
                  aria-label={
                    'Highlight issues for ' +
                    who +
                    ', ' +
                    existing +
                    ' open, ' +
                    added +
                    ' from you, ' +
                    l.dueThisWeek +
                    ' due this week'
                  }
                  onClick={() => setFocus(chosen ? '' : l.accountId)}
                >
                  <Portrait id={l.accountId} name={who} size={38} />
                  <div>
                    <div className="tr-total">
                      <strong>{who}</strong>
                      <span>
                        {existing > 0 || !added ? existing : ''} {added > 0 && <b>+{added}</b>}
                      </span>
                    </div>
                    <div className="tr-bar" aria-hidden="true">
                      <i style={{ transform: 'scaleX(' + l.items.length / peak + ')' }} />
                      <i style={{ transform: 'scaleX(' + existing / peak + ')' }} />
                    </div>
                    <div className="tr-queue" aria-hidden>
                      {assigned.slice(0, 3).map((r) => (
                        <span key={r.rowId} data-projected={r.rowId === preview?.rowId}>
                          {r.item.key || r.item.title}
                        </span>
                      ))}
                      {assigned.length > 3 && <small>+{assigned.length - 3}</small>}
                      {!assigned.length && (
                        <small>{moving ? (allowed ? 'Drop here' : 'Unavailable') : 'None from you'}</small>
                      )}
                    </div>
                    {(chosen || heavy.has(l.accountId)) && (
                      <div className="tr-due">
                        {l.dueThisWeek} due this week {heavy.has(l.accountId) && <b>Heavy load</b>}
                      </div>
                    )}
                  </div>
                  {chosen && assigned.length > 3 && (
                    <span className="tr-selection">
                      {assigned
                        .slice(3)
                        .map((r) => r.item.key || r.item.title)
                        .join(', ')}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="tr-foot">
            {run ? (
              <Progress run={run} />
            ) : readonly ? (
              <strong>
                <Icon name="check" /> Handed off
              </strong>
            ) : (
              <>
                {!demo && <p>Each handoff adds a Jira comment.</p>}
                <Button wide variant="primary" disabled={frozen || !selected.length} onClick={apply}>
                  {demo ? 'Simulate handoff' : 'Hand off'} ({selected.length})
                </Button>
              </>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}

const filters = [
  ['all', 'All issues'],
  ['give-back', 'Available'],
  ['done', 'Completed'],
  ['keep-with-cover', 'Staying put'],
] as const;
type Filter = (typeof filters)[number][0];

export function Returns({ demo, rows, setRows, name, loading, ended, leave, giveBack, myId }: Incoming) {
  const [filter, setFilter] = useState<Filter>('all');
  const all = rows.filter((r) => r.proposal === 'give-back');
  const chosen = all.filter((r) => r.decision.selected);
  const active = filter === 'all' || rows.some((r) => r.proposal === filter) ? filter : 'all';
  const visible = rows.filter((r) => active === 'all' || r.proposal === active);
  const selectedInView = visible.filter((r) => r.proposal === 'give-back' && r.decision.selected);
  const hiddenCount = chosen.length - selectedInView.length;
  const owner = (id: string) => (id ? name(id) : 'Unassigned');
  const exportIssues = () =>
    exportLog([
      ['Issue', 'Title', 'Current owner', 'Status', 'Source'],
      ...rows.map((r) => [
        r.item.key || r.ref,
        r.item.title,
        owner(r.item.owner),
        r.item.status || '',
        r.via,
      ]),
    ]);
  return (
    <section className="tr-shell" aria-label="Return brief">
      {rows.length > 0 && (
        <div className="tr-toolbar">
          <div className="tr-filters" role="group" aria-label="Filter issues">
            {filters.map(([key, label]) => {
              const n = key === 'all' ? rows.length : rows.filter((r) => r.proposal === key).length;
              return (
                n > 0 && (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active === key}
                    onClick={() => setFilter(key)}
                  >
                    {label} <b>{n}</b>
                  </button>
                )
              );
            })}
          </div>
          <Button compact icon="page" onClick={exportIssues}>
            Export CSV
          </Button>
        </div>
      )}
      {!rows.length && (
        <div className="tr-empty">
          <Icon name="arrived" size={20} />
          <strong>{loading ? 'Checking your issues' : 'No issues to return'}</strong>
        </div>
      )}
      <div className="tr-returns">
        {visible.map((r) => {
          const { item, proposal, decision } = r;
          const canMove = proposal === 'give-back';
          const done = proposal === 'done';
          const mine = !!myId && item.owner === myId;
          const selected = canMove && decision.selected;
          return (
            <article
              key={r.ref}
              className="tr-slip"
              data-selected={selected}
              data-done={done}
              data-returned={mine && item.status === 'Back with you'}
            >
              {canMove ? (
                <Tick
                  checked={selected}
                  disabled={!!loading}
                  label={'Take back ' + (item.key || item.title)}
                  toggle={(on) =>
                    setRows(rows.map((x) => (x.ref === r.ref ? { ...x, decision: { selected: on } } : x)))
                  }
                />
              ) : (
                <div className="tr-mark">
                  <Icon name={done ? 'check' : mine ? 'back' : 'held'} size={20} />
                </div>
              )}
              <div className="tr-copy">
                <div className="tr-meta">
                  <IssueKey item={item} demo={demo} />
                  {r.whileAway.statusFrom && r.whileAway.statusFrom !== item.status && (
                    <span>
                      {r.whileAway.statusFrom}
                      <Icon name="routed" />
                      {item.status}
                    </span>
                  )}
                  {r.whileAway.comments > 0 && (
                    <span>
                      <Icon name="ask" />
                      {r.whileAway.comments}
                    </span>
                  )}
                </div>
                <h3 title={item.title}>{item.title}</h3>
              </div>
              <div className="tr-current">
                {item.owner && <Portrait id={item.owner} name={owner(item.owner)} size={34} />}
                <div>
                  <strong>{owner(item.owner)}</strong>
                </div>
              </div>
              {canMove ? (
                <button
                  type="button"
                  className="tr-state tr-decision"
                  aria-pressed={selected}
                  disabled={!!loading}
                  aria-label={'Return ' + (item.key || item.title) + ' to me'}
                  onClick={() =>
                    setRows(
                      rows.map((x) => (x.ref === r.ref ? { ...x, decision: { selected: !selected } } : x)),
                    )
                  }
                >
                  {selected ? 'Take back' : 'Keep with cover'}
                </button>
              ) : (
                <strong className="tr-state">
                  {done
                    ? 'Completed'
                    : mine
                      ? item.status === 'Back with you'
                        ? 'Back with you'
                        : 'With you'
                      : 'Stays in place'}
                </strong>
              )}
            </article>
          );
        })}
      </div>
      <div className="tr-summary">
        <div className="tr-backline" aria-hidden>
          {Array.from(new Set(chosen.map((r) => r.item.owner)))
            .slice(0, 3)
            .map((id) => (
              <Portrait key={id} id={id} name={owner(id)} size={36} />
            ))}
          {chosen.length > 0 && <Icon name="routed" size={20} />}
          {myId && <Portrait id={myId} name={name(myId)} size={40} />}
        </div>
        <div aria-live="polite">
          <strong>{ended ? 'Cover ended' : 'Cover in progress'}</strong>
          {all.length > 0 && (
            <span>
              {chosen.length} of {all.length} selected
              {hiddenCount > 0 ? ' · ' + hiddenCount + ' hidden by filter' : ''}
            </span>
          )}
        </div>
        {all.length > 1 && (
          <button
            type="button"
            className="tr-bulk"
            disabled={!!loading}
            onClick={() =>
              setRows(
                rows.map((r) =>
                  r.proposal === 'give-back'
                    ? { ...r, decision: { selected: chosen.length !== all.length } }
                    : r,
                ),
              )
            }
          >
            {chosen.length === all.length ? 'Clear selection' : 'Select all'}
          </button>
        )}
        {!ended ? (
          <Button variant="primary" disabled={!!loading} onClick={leave}>
            {demo ? 'End sample cover' : 'End live cover now'}
          </Button>
        ) : (
          all.length > 0 && (
            <Button variant="primary" disabled={!chosen.length || !!loading} onClick={giveBack}>
              Take back selected ({chosen.length})
            </Button>
          )
        )}
      </div>
    </section>
  );
}
