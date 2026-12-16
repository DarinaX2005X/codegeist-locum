// HR leave helps score availability. It does not authorize replies on someone's behalf.
import type { Absence } from '../../shared/types';
import { listByPrefix } from '../platform';

export { DEFAULT_POLICY } from './policy';

/** Active on `today`: not cancelled or ended, and today within its days. */
export function isActiveOn(a: Pick<Absence, 'status' | 'from' | 'to'>, today: string): boolean {
  if (a.status === 'cancelled' || a.status === 'ended') return false;
  return a.from <= today && today <= a.to;
}

export async function locumAbsences(): Promise<Absence[]> {
  const rows = await listByPrefix<Absence>('absence:', Number.MAX_SAFE_INTEGER);
  return rows.map((r) => r.value).filter((a): a is Absence => !!a && typeof a === 'object' && !!(a as Absence).accountId && !!(a as Absence).from);
}

/** Merges both sources; Locum's own record wins for a person whose leave request it imported or overlaps. */
export function mergeAbsences(locum: Absence[], leave: Absence[], today: string): Absence[] {
  const active = locum.filter((a) => isActiveOn(a, today));
  const imported = new Set(locum.map((a) => a.sourceRef).filter(Boolean));
  const covered = new Set(active.map((a) => a.accountId));
  const fromLeave = leave.filter((l) => isActiveOn(l, today) && !imported.has(l.sourceRef) && !covered.has(l.accountId));
  // Newest Locum record first, so a re-marked absence wins over an older one for the same person.
  active.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return [...active, ...fromLeave];
}

export async function activeAbsences(today: string): Promise<Absence[]> {
  const locum = await locumAbsences();
  return mergeAbsences(locum.filter(a => !!a.coverMapVersion), [], today);
}
