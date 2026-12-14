// The stand-in picker: the slip's «For» field (trigger) and its menu (design/kit/kit.js trigger, menu).
// Menu: Locum's pick on slip paper, Also fits, Away or a different job (disabled with the reason),
// and apart «Nobody, keep with …». Arrows, Enter, Escape, outside click; pops from the trigger's top right.
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { Avatar } from './primitives';
import type { LoadView, PersonView } from './types';
import { Week, isOverSay } from './week';
import { cx, flag } from './util';

/** The dashed disc with a lock: «nobody takes it». */
export function KeepSign() {
  return (
    <span className="lc-option__keep" aria-hidden="true">
      <Icon name="held" />
    </span>
  );
}

/* ---------- trigger ---------- */

export interface PickerTriggerProps {
  /** «For», «Now with», «Covered by», «Deputy», «Stays with», «Hold for». */
  forLabel: string;
  name: string;
  /** The receiver; absent for «keep with the owner». */
  person?: PersonView;
  /** The sentence under the name: the receiver's week («Busy Tue and Wed») or availability («Out Mon 21 to Thu 24 Dec»). */
  say?: string;
  /** Wine sentence. Defaults to «Too much on …». */
  over?: boolean;
  /** The receiver's week with what this choice adds. */
  load?: LoadView;
  keep?: boolean;
  expanded?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  onClick?: () => void;
  /** Kit gallery only. */
  demoHover?: boolean;
  controls?: string;
}

export const PickerTrigger = React.forwardRef<HTMLButtonElement, PickerTriggerProps>(function PickerTrigger(
  { forLabel, name, person, say, over, load, keep, expanded = false, disabled, ariaLabel, onClick, demoHover, controls },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      className={cx('lc-picker__trigger', demoHover && 'is-hover')}
      aria-haspopup="listbox"
      aria-expanded={expanded}
      aria-controls={expanded ? controls : undefined}
      data-keep={flag(keep)}
      disabled={disabled}
      aria-label={ariaLabel}
      onClick={onClick}
    >
      {keep || !person ? <KeepSign /> : <Avatar person={person} size={40} />}
      <span className="lc-picker__who">
        <span className="lc-picker__for">{forLabel}</span>
        <span className="lc-picker__name">{name}</span>
        {say && (
          <span className="lc-weekline__say" data-over={flag(over ?? isOverSay(say))}>
            {say}
          </span>
        )}
      </span>
      {load && !keep && <Week load={load} />}
      <span className="lc-picker__chev">
        <Icon name="chevron" />
      </span>
    </button>
  );
});

/* ---------- menu ---------- */

export interface PickOption {
  id: string;
  person: PersonView;
  /** One reason in words: «5 Refunds issues closed in 90 days», «Vacation, back Wed 6 Jan». */
  why: string;
  load?: LoadView;
}

export interface PickMenu {
  /** aria label of the list: «Who takes PAY-142». */
  label: string;
  pick?: PickOption;
  also: PickOption[];
  /** Shown disabled, with the reason. */
  unfit: PickOption[];
  /** The apart choice: nobody takes it. */
  keep?: { name: string; why: string };
  heads?: { pick?: string; also?: string; unfit?: string };
}

export const KEEP = 'keep';

/** Ids of the options a keyboard can land on, in menu order. */
function enabledIds(m: PickMenu): string[] {
  return [...(m.pick ? [m.pick.id] : []), ...m.also.map((o) => o.id), ...(m.keep ? [KEEP] : [])];
}

export interface MenuProps {
  menu: PickMenu;
  selected: string;
  active?: string;
  onChoose?: (id: string) => void;
  onHover?: (id: string) => void;
  /** In the kit gallery: laid out in flow instead of floating. */
  isStatic?: boolean;
  up?: boolean;
  id?: string;
}

export const Menu = React.forwardRef<HTMLDivElement, MenuProps>(function Menu({ menu, selected, active, onChoose, onHover, isStatic, up, id }, ref) {
  const heads = { pick: "Locum's pick", also: 'Also fits', unfit: 'Away or a different job', ...menu.heads };
  const opt = (o: PickOption, disabled = false) => (
    <button
      key={o.id}
      type="button"
      className="lc-option"
      role="option"
      data-pid={o.id}
      aria-selected={o.id === selected}
      aria-disabled={disabled || undefined}
      data-active={flag(!disabled && active === o.id)}
      tabIndex={-1}
      onMouseEnter={() => !disabled && onHover?.(o.id)}
      onClick={() => !disabled && onChoose?.(o.id)}
    >
      <Avatar person={o.person} away={disabled} />
      <span className="lc-option__text">
        <span className="lc-option__name">{o.person.name}</span>
        <span className="lc-option__why">{o.why}</span>
      </span>
      {!disabled && o.load && <Week load={o.load} />}
    </button>
  );
  return (
    <div ref={ref} id={id} className={cx('lc-menu', isStatic && 'lc-menu--static')} role="listbox" aria-label={menu.label} data-up={flag(up)}>
      {menu.pick && (
        <div className="lc-menu__group lc-menu__group--pick" role="group" aria-label={heads.pick}>
          <div className="lc-menu__head">{heads.pick}</div>
          {opt(menu.pick)}
        </div>
      )}
      {menu.also.length > 0 && (
        <div className="lc-menu__group" role="group" aria-label={heads.also}>
          <div className="lc-menu__head">{heads.also}</div>
          {menu.also.map((o) => opt(o))}
        </div>
      )}
      {menu.unfit.length > 0 && (
        <div className="lc-menu__group" role="group" aria-label={heads.unfit}>
          <div className="lc-menu__head">{heads.unfit}</div>
          {menu.unfit.map((o) => opt(o, true))}
        </div>
      )}
      {menu.keep && (
        <div className="lc-menu__group lc-menu__group--apart" role="group" aria-label="Nobody">
          <button
            type="button"
            className="lc-option"
            role="option"
            data-pid={KEEP}
            aria-selected={selected === KEEP}
            data-active={flag(active === KEEP)}
            tabIndex={-1}
            onMouseEnter={() => onHover?.(KEEP)}
            onClick={() => onChoose?.(KEEP)}
          >
            <KeepSign />
            <span className="lc-option__text">
              <span className="lc-option__name">{menu.keep.name}</span>
              <span className="lc-option__why">{menu.keep.why}</span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
});

/* ---------- the working picker ---------- */

export interface StandInPickerProps {
  menu: PickMenu;
  /** The chosen id, or KEEP. */
  value: string;
  onChange: (id: string) => void;
  /** What the closed picker shows for the current value. */
  trigger: Omit<PickerTriggerProps, 'expanded' | 'onClick' | 'controls'>;
}

/** Trigger and menu together, with keyboard and outside-click handling. */
export function StandInPicker({ menu, value, onChange, trigger }: StandInPickerProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<string>();
  const [up, setUp] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trig = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();

  const close = useCallback((focusBack: boolean) => {
    setOpen(false);
    if (focusBack) trig.current?.focus();
  }, []);
  const choose = useCallback((pid: string) => {
    close(true);
    if (pid !== value) onChange(pid);
  }, [close, onChange, value]);

  const toggle = () => {
    if (open) return close(true);
    const ids = enabledIds(menu);
    setActive(ids.includes(value) ? value : ids[0]);
    setOpen(true);
  };

  // Opens upward when the scroll area below the trigger is too short and there is more room above.
  useLayoutEffect(() => {
    if (!open || !trig.current || !list.current) return;
    const t = trig.current.getBoundingClientRect();
    let bottom = window.innerHeight;
    let top = 0;
    for (let el = trig.current.parentElement; el; el = el.parentElement) {
      const o = getComputedStyle(el).overflowY;
      if (o === 'auto' || o === 'scroll' || o === 'hidden') {
        const r = el.getBoundingClientRect();
        bottom = Math.min(bottom, r.bottom);
        top = Math.max(top, r.top);
        break;
      }
    }
    const need = list.current.offsetHeight + 6;
    setUp(bottom - t.bottom < need && t.top - top > bottom - t.bottom);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) close(false);
    };
    const onKey = (e: KeyboardEvent) => {
      const ids = enabledIds(menu);
      const cur = active ? ids.indexOf(active) : -1;
      if (e.key === 'Escape') { e.preventDefault(); close(true); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const next = ids[(cur + (e.key === 'ArrowDown' ? 1 : -1) + ids.length) % ids.length];
        setActive(next);
        list.current?.querySelector(`[data-pid="${CSS.escape(next)}"]`)?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter' && cur >= 0) { e.preventDefault(); choose(ids[cur]); }
      else if (e.key === 'Tab') close(false);
    };
    document.addEventListener('mousedown', onDown);
    // Capture, so an open menu takes Escape before a dialog around it does.
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, active, menu, choose, close]);

  return (
    <div className="lc-picker" ref={wrap}>
      <PickerTrigger ref={trig} {...trigger} expanded={open} controls={id} onClick={toggle} />
      {open && <Menu ref={list} id={id} menu={menu} selected={value} active={active} onHover={setActive} onChoose={choose} up={up} />}
    </div>
  );
}
