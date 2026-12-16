import React, { useEffect, useState } from 'react';
import { callOrThrow } from '@app/bridge/api';
import logo from '@design/brand/locum-forest.svg';
import { Icon } from '@app/kit/icons';
import { dayLabel } from '@shared/engine';
import type { ResolverData } from '@shared/types';
import './panel.css';

export function Panel() {
  const [note, setNote] = useState<ResolverData<'issue.note'>>();
  const [attempt, retry] = useState(0);
  const [error, fail] = useState('');
  useEffect(() => {
    let mounted = true;
    callOrThrow('issue.note', {})
      .then((result) => {
        if (mounted) setNote(result);
      })
      .catch((e) => {
        if (mounted) fail(e.message);
      });
    return () => {
      mounted = false;
    };
  }, [attempt]);
  const status = note?.done
    ? 'Completed'
    : note?.returned
      ? 'Returned'
      : note?.matched
        ? 'Handed off'
        : 'Owner changed';
  return (
    <section className="lc-root issue-note" aria-label="Issue handoff">
      <header>
        <img alt="Locum" src={logo} height={19} />
        {note && <strong>{status}</strong>}
      </header>
      {note ? (
        <div className="note-owner">
          <small>Current owner</small>
          <b>{note.owner}</b>
          <div>
            <Icon name="due" />
            Cover through {dayLabel(note.until)} {note.until.slice(0, 4)} UTC
          </div>
        </div>
      ) : error ? (
        <div className="note-body" role="alert">
          {error}
          <button
            onClick={() => {
              fail('');
              retry((v) => v + 1);
            }}
          >
            <Icon name="retry" />
            Try again
          </button>
        </div>
      ) : (
        <div className="note-body" role="status">
          {note === undefined ? 'Checking handoff…' : 'No handoff recorded.'}
        </div>
      )}
    </section>
  );
}
