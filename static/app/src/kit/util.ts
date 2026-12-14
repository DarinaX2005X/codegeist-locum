// Small helpers shared by the kit components.
import type React from 'react';

/** Joins class names, skipping empty ones. */
export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}

/** A boolean data attribute: present ('') when true, absent when false. */
export const flag = (on: unknown): '' | undefined => (on ? '' : undefined);

/** «Anna Lindqvist» → «AL». */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

/** A stable hue for an avatar disc, from the person's id or name. The hue means nothing else. */
export function hueOf(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return h % 360;
}

/** CSS custom properties on a style object, typed for React. */
export function vars(v: Record<string, string | number>): React.CSSProperties {
  return v as unknown as React.CSSProperties;
}

/** «Mon 14 Dec» from 'YYYY-MM-DD', the way every date reads in Locum. */
export function dayLabel(iso: string, { year = false }: { year?: boolean } = {}): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const wd = date.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
  const mo = date.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
  return `${wd} ${d} ${mo}${year ? ` ${y}` : ''}`;
}

/** «12:03» from an ISO timestamp, in the viewer's time zone unless one is given. */
export function timeLabel(iso: string, timeZone?: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone });
}

/** «just now», «5 min ago», «1 h ago». */
export function agoLabel(iso: string, now = Date.now()): string {
  const min = Math.round((now - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}
