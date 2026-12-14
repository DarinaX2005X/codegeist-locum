// The in/out magnet: a person's state on the board. Grey magnet at In, red magnet slid to Out.
// On the board the magnet is the control that opens Mark out; on hover it nudges toward the other side.
import React from 'react';
import { cx } from './util';

export type InOutState = 'in' | 'out' | 'soon';

function Slot() {
  return (
    <span className="lc-inout__slot" aria-hidden="true">
      <span className="lc-inout__mag" />
    </span>
  );
}

export interface InOutProps {
  state: InOutState;
  /** «In», «Out», or the person's short name on the switchboard. */
  word?: string;
  /** «until 6 Jan», «back Wed 6 Jan». */
  note?: React.ReactNode;
  large?: boolean;
}

/** The magnet as a statement (not a control). */
export function InOut({ state, word, note, large }: InOutProps) {
  return (
    <span className={cx('lc-inout', large && 'lc-inout--lg')} data-state={state}>
      <Slot />
      <span>
        <span className="lc-inout__word">{word ?? (state === 'in' ? 'In' : 'Out')}</span>
        {note && <> <span className="lc-quiet">{note}</span></>}
      </span>
    </span>
  );
}

export interface MagnetProps {
  state: InOutState;
  /** Says what pressing does: «Mark Ben out», «Anna is out. Change». */
  label: string;
  onClick?: () => void;
}

/** The magnet on the board: pressing it opens Mark out (or the absence when already out). */
export function Magnet({ state, label, onClick }: MagnetProps) {
  return (
    <button type="button" className="lc-inout lc-inout--btn" data-state={state} aria-label={label} onClick={onClick}>
      <Slot />
      <span className="lc-inout__word">{state === 'in' ? 'In' : 'Out'}</span>
    </button>
  );
}
