// Reason text: the one place that turns evidence into the words the window, the thread reply, the agent and the CSV show.

import type { AbsenceKind, CandidateScore, Evidence } from '../types';
import { kindWord } from './context';

/** Up to three phrases joined with « · ». The same function for every surface. */
export function reasonText(evidence: Evidence[], _locale = 'en', max = 3): string {
  return evidence
    .map((e) => e.phrase.trim())
    .filter((p) => p.length > 0)
    .slice(0, max)
    .join(' · ');
}

/** «at a conference», «on vacation», «off sick». */
export function outPhrase(kind: AbsenceKind | 'unknown'): string {
  switch (kind) {
    case 'leave':
      return 'on vacation';
    case 'sick':
      return 'off sick';
    case 'conference':
      return 'at a conference';
    case 'parental':
      return 'on parental leave';
    case 'exit':
      return 'leaving';
    default:
      return kindWord(kind) === 'away' ? 'out' : kindWord(kind);
  }
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Ensures the first letter is upper case, for a reason used as a sentence. */
export function sentence(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

/**
 * Why a runner-up lost to the chosen cover, in one phrase, from the stored scores only
 * (so the UI can show it for any row without another round trip).
 */
export function whyLost(winner: CandidateScore, loser: CandidateScore, names: { winner: string; subject: string }): string {
  if (loser.excluded) return loser.excluded.detail;
  const ev = (c: CandidateScore, kind: Evidence['kind']) => c.evidence.find((e) => e.kind === kind);
  const away = ev(loser, 'availability');
  const gaps = [
    { k: 'similar', d: 0.55 * (winner.similar - loser.similar) },
    { k: 'cowork', d: 0.25 * (winner.cowork - loser.cowork) },
    { k: 'load', d: 0.2 * (loser.loadAfter - winner.loadAfter) },
    { k: 'away', d: away && !ev(winner, 'availability') ? 0.3 * Math.min(1, away.value / 10) : 0 },
  ].sort((a, b) => b.d - a.d);
  const top = gaps[0];
  if (!top || top.d <= 0) return `scored just below ${names.winner}`;
  switch (top.k) {
    case 'similar': {
      const l = ev(loser, 'similar-work')?.value ?? 0;
      const w = ev(winner, 'similar-work')?.value ?? 0;
      return `less of this work: ${l} items against ${names.winner}'s ${w}`;
    }
    case 'cowork':
      return `has worked less with ${names.subject} than ${names.winner} has`;
    case 'load': {
      const l = ev(loser, 'load')?.value ?? 0;
      const w = ev(winner, 'load')?.value ?? 0;
      return `busier: ${l} open items against ${names.winner}'s ${w}`;
    }
    default:
      return away?.phrase ?? `less available than ${names.winner}`;
  }
}
