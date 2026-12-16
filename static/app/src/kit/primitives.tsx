// Primitives of the Locum kit: people, fact chips, buttons, links, tick boxes, printed boxes,
// fields, the segmented choice, notices, the stages of a real wait. Class names and data-state
// values are the ones in design/components.css and design/screens.css.
import React, { useRef, useState } from 'react';

import { Icon, type IconName } from './icons';
import type { BoxView, FactKind, PersonView } from './types';
import { cx, flag, hueOf, initials, vars } from './util';

/* ---------- people ---------- */

export type AvatarSize = 24 | 32 | 40 | 64;

/** Initials on a tinted disc (what Jira shows without a photo); a real photo when there is one. Away people are greyed. */
export function Avatar({ person, size = 32, away }: { person: PersonView; size?: AvatarSize; away?: boolean }) {
  const [broken, setBroken] = useState(false);
  const hue = person.hue ?? hueOf(person.id || person.name);
  return (
    <span className={cx('lc-avatar', size !== 32 && `lc-avatar--${size}`)} style={vars({ '--hue': hue })} data-away={flag(away)} aria-hidden="true">
      {person.avatarUrl && !broken ? <img src={person.avatarUrl} alt="" onError={() => setBroken(true)} /> : initials(person.name)}
    </span>
  );
}

/** Avatar, name and a quiet second line (the role, or what is said about them right now). */
export function Person({ person, size = 32, away, role }: { person: PersonView; size?: AvatarSize; away?: boolean; role?: React.ReactNode }) {
  return (
    <span className="lc-person">
      <Avatar person={person} size={size} away={away} />
      <span className="lc-person__text">
        <span className="lc-person__name">{person.name}</span>
        <span className="lc-person__role">{role ?? person.role}</span>
      </span>
    </span>
  );
}

/** Avatar beside free text: «Ben Okafor, covering Refunds for Anna», «Held for Anna». */
export function PersonLine({ person, size = 24, away, children }: { person: PersonView; size?: AvatarSize; away?: boolean; children: React.ReactNode }) {
  return (
    <span className="lc-person">
      <Avatar person={person} size={size} away={away} />
      <span>{children}</span>
    </span>
  );
}

export const shortName = (p: PersonView) => p.short ?? p.name.split(' ')[0];

/* ---------- fact chips: one fact, its own sign, opens the items it was counted from ---------- */

export interface FactProps {
  kind: FactKind;
  children: React.ReactNode;
  onOpen?: () => void;
  /** Due within a day: the chip turns wine. */
  soon?: boolean;
  /** Plays the short arrival once (after the receiver changed). Remount with a new key to replay. */
  changed?: boolean;
  /** Kit gallery only: shows the hover look at rest. */
  demoHover?: boolean;
  title?: string;
}

export function Fact({ kind, children, onOpen, soon, changed, demoHover, title }: FactProps) {
  return (
    <button type="button" className={cx('lc-fact', demoHover && 'is-hover')} data-kind={kind} data-soon={flag(soon)} data-changed={flag(changed)} onClick={onOpen} title={title}>
      <Icon name={kind} />
      <span>{children}</span>
    </button>
  );
}

export function Facts({ children }: { children: React.ReactNode }) {
  return <span className="lc-facts">{children}</span>;
}

/** «Due today» / «Due Wed 16 Dec», wine when it is due within a day. */
export function DueFact({ when, soon, onOpen }: { when: string; soon?: boolean; onOpen?: () => void }) {
  return (
    <Fact kind="due" soon={soon} onOpen={onOpen}>
      Due <b>{when}</b>
    </Fact>
  );
}

/* ---------- buttons ---------- */

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'quiet' | 'retry' | 'on-accent';
  compact?: boolean;
  wide?: boolean;
  /** Pending: the label names the running operation («Handing off 8…») and presses are ignored. */
  busy?: boolean;
  icon?: IconName;
  /** Kit gallery only: shows a state at rest. */
  demo?: 'hover' | 'focus' | 'active';
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', compact, wide, busy, icon, demo, className, children, type = 'button', onClick, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cx('lc-btn', variant !== 'secondary' && `lc-btn--${variant}`, compact && 'lc-btn--compact', wide && 'lc-btn--wide', demo && `is-${demo}`, className)}
      aria-busy={busy || undefined}
      onClick={busy ? undefined : onClick}
      {...rest}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
});

/* ---------- text link ---------- */

/** Opens a Jira or Confluence address from inside Locum: the host page navigates, a new tab for other sites. */
export function openAddress(href: string, newTab = false) {
  const go = import('@forge/bridge').then(({router})=>newTab ? router.open(href) : router.navigate(href));
  go.catch(() => window.open(href, '_blank', 'noopener'));
}

export interface TextLinkProps {
  children: React.ReactNode;
  href?: string;
  onClick?: () => void;
  quiet?: boolean;
  small?: boolean;
  /** Kit gallery only. */
  demoHover?: boolean;
  newTab?: boolean;
  className?: string;
}

/** Accent ink, no underline at rest, a 1.5 px underline drawn in from the left on hover. */
export function TextLink({ children, href, onClick, quiet, small, demoHover, newTab, className }: TextLinkProps) {
  const cls = cx('lc-link', quiet && 'lc-link--quiet', small && 'lc-small', demoHover && 'is-hover', className);
  if (href) {
    return (
      <a className={cls} href={href} onClick={(e) => { e.preventDefault(); onClick ? onClick() : openAddress(href, newTab); }}>
        {children}
      </a>
    );
  }
  return (
    <button type="button" className={cls} onClick={onClick}>
      {children}
    </button>
  );
}

/* ---------- tick box (the pad's printed box, as a control) ---------- */

export interface TickProps {
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  children?: React.ReactNode;
  ariaLabel?: string;
  className?: string;
}

export function Tick({ checked, onChange, disabled, children, ariaLabel, className }: TickProps) {
  return (
    <label className={cx('lc-tick', className)}>
      <input type="checkbox" checked={checked} disabled={disabled} aria-label={ariaLabel} onChange={(e) => onChange?.(e.target.checked)} />
      {children}
    </label>
  );
}

/** A printed box on a slip: the state is ticked on the slip itself. Not a control. */
export function Box({ label, on, tone }: BoxView) {
  return (
    <span className="lc-box" data-on={flag(on)} data-tone={tone}>
      {label}
    </span>
  );
}

/* ---------- fields ---------- */

export type FieldState = 'rest' | 'focus' | 'filled' | 'pending' | 'error';

export interface FieldProps {
  label: string;
  /** The control's id: the label points at it. Without it the label is plain text (for a group like the segmented choice). */
  htmlFor?: string;
  state?: FieldState;
  /** Help, or the error beside the field. Omit to leave no help line at all. */
  help?: React.ReactNode;
  children: React.ReactNode;
}

export function Field({ label, htmlFor, state, help, children }: FieldProps) {
  return (
    <div className="lc-field" data-state={state}>
      {htmlFor ? (
        <label className="lc-field__label" htmlFor={htmlFor}>
          {label}
        </label>
      ) : (
        <span className="lc-field__label">{label}</span>
      )}
      {children}
      {help !== undefined && <div className="lc-field__help">{help}</div>}
    </div>
  );
}

/** The field's box: a leading sign, the input, an optional action at the end. */
export function FieldBox({ icon, focus, children }: { icon?: IconName; focus?: boolean; children: React.ReactNode }) {
  return (
    <div className={cx('lc-field__box', focus && 'is-focus')}>
      {icon && <Icon name={icon} />}
      {children}
    </div>
  );
}

export interface TextFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  label: string;
  id: string;
  icon?: IconName;
  help?: React.ReactNode;
  state?: FieldState;
  onChange?: (value: string) => void;
  action?: React.ReactNode;
}

export function TextField({ label, id, icon, help, state, onChange, action, ...input }: TextFieldProps) {
  return (
    <Field label={label} htmlFor={id} state={state} help={help}>
      <FieldBox icon={icon} focus={state === 'focus'}>
        <input id={id} aria-invalid={state === 'error' || undefined} onChange={(e) => onChange?.(e.target.value)} {...input} />
        {action}
      </FieldBox>
    </Field>
  );
}

/* ---------- segmented choice ---------- */

export interface SegProps<T extends string> {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange?: (value: T) => void;
}

/** One of a few, on an inset plate; arrows move the choice. */
export function Seg<T extends string>({ label, options, value, onChange }: SegProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (dir: number) => {
    const i = options.findIndex((o) => o.value === value);
    const next = options[(i + dir + options.length) % options.length];
    onChange?.(next.value);
    requestAnimationFrame(() => ref.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus());
  };
  return (
    <div
      ref={ref}
      className="lc-seg"
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); move(1); }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      }}
    >
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" className="lc-seg__opt" aria-checked={o.value === value} tabIndex={o.value === value ? 0 : -1} onClick={() => onChange?.(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ---------- notices next to the action ---------- */

export function Notice({ icon, tone, children, action }: { icon: IconName; tone?: 'dropped' | 'checked'; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="lc-notice" data-tone={tone}>
      <Icon name={icon} />
      <div>{children}</div>
      {action ?? <span />}
    </div>
  );
}

/* ---------- the stages of a real wait ---------- */

export interface StageView {
  text: string;
  st: 'done' | 'now' | 'todo';
}

/** Real stages as they happen: ticked when done, the running one in ink with a breathing dot. */
export function Stages({ stages }: { stages: StageView[] }) {
  return (
    <ol className="lc-stages" aria-live="polite">
      {stages.map((s) => (
        <li key={s.text} data-st={s.st}>
          {s.st === 'done' ? <Icon name="check" /> : <span className="lc-stages__dot" />}
          {s.text}
        </li>
      ))}
    </ol>
  );
}
