// View shapes the kit components take. Screens build them from the shared contracts
// (@shared/types) with the helpers in ./adapters.ts, so a component never reads a resolver payload itself.
import type React from 'react';
import type { IconName } from './icons';

/** A person as the interface shows them. */
export interface PersonView {
  id: string; // accountId
  name: string; // «Anna Lindqvist»
  short?: string; // «Anna»; defaults to the first word of name
  role?: string; // «Backend engineer»
  avatarUrl?: string; // a real photo only; Jira's generated initials avatars are dropped by the adapter
  hue?: number; // avatar disc hue; derived from id when absent
}

/** Work due per working day, in the engine's weighted units (an item due that day counts 1, the day before 0.5). */
export interface LoadView {
  own: number[]; // what the person already has
  incoming: number[]; // what this handoff or cover adds
}

/** The sign a fact chip carries: what kind of fact it is. */
export type FactKind = Extract<IconName, 'due' | 'similar' | 'together' | 'week' | 'only' | 'ramp' | 'routed' | 'approve' | 'page' | 'check' | 'out'>;

export interface FactView {
  kind: FactKind;
  text: React.ReactNode; // the figure inside it set in <b>
}

/** The Hand off window row: one state at a time (DESIGN, Darina's layout). */
export type HandoffRowState = 'proposed' | 'changed' | 'keep' | 'off' | 'passing' | 'passed' | 'dropped';

/** A slip's printed tick box. */
export interface BoxView {
  label: string;
  on: boolean;
  tone?: 'checked' | 'needs';
}
