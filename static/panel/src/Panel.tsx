import React, { useEffect, useState } from 'react';
import { getUiContext } from '@app/bridge/api';

/** Placeholder until the cover builder reads `locum.handoff` and the CoverEvent for this issue. */
export function Panel() {
  const [key, setKey] = useState<string>();
  useEffect(() => {
    getUiContext().then((c) => setKey(c.issueKey)).catch(() => undefined);
  }, []);
  return (
    <div style={{ padding: 'var(--s-3)', fontFamily: 'var(--font)', color: 'var(--color-text)' }}>
      <p className="lc-body" style={{ color: 'var(--color-text-quiet)', margin: 0 }}>
        {key ? `Nobody covering ${key} is out.` : 'Locum'}
      </p>
    </div>
  );
}
