import React, { useEffect, useState } from 'react';
import { callOrThrow } from '@app/bridge/api';
import logo from '@design/brand/locum-forest.svg';
import type { ResolverData } from '@shared/types';

export function Panel() {
  const [note, setNote] = useState<ResolverData<'issue.note'>>();
  const [error, fail] = useState('');
  useEffect(() => {
    callOrThrow('issue.note', {})
      .then(setNote)
      .catch((e) => fail(e.message));
  }, []);
  return (
    <div className="lc-root" style={{ padding: 16, background: '#103d32', color: 'white', borderRadius: 14 }}>
      <img alt="Locum" src={logo} height={22} />
      {note ? (
        <>
          <h3>
            {note.done
              ? 'Completed'
              : note.returned
                ? 'Returned'
                : !note.matched
                  ? 'Owner changed'
                  : 'Handed off'}
          </h3>
          <div>
            Current assignee В· <b>{note.owner}</b>
          </div>
          <small>Scheduled cover through {note.until} UTC</small>
        </>
      ) : (
        <p>
          {error || (note === undefined ? 'Checking handoffвЂ¦' : 'No Locum handoff note on this issue.')}
        </p>
      )}
    </div>
  );
}
