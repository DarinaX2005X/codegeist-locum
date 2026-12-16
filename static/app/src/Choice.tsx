import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './kit';
import { Portrait } from './Portrait';

export type Option = { id: string; name: string; detail?: string; disabled?: boolean };

export function Choice({
  label,
  options,
  value,
  change,
  disabled,
  people = false,
  preview,
}: {
  label: string;
  options: Option[];
  value: string;
  change: (id: string) => void;
  disabled?: boolean;
  people?: boolean;
  preview?: (opt?: Option) => void;
}) {
  const id = useId();
  const anchor = useRef<HTMLButtonElement>(null),
    list = useRef<HTMLDivElement>(null);
  const search = useRef({ q: '', at: 0 });
  const [open, toggle] = useState(false);
  const current = options.find((o) => o.id === value) ?? options[0];
  const [active, point] = useState(current.id);
  const choice = options.find((o) => o.id === active);
  const close = () => {
    if (open) {
      toggle(false);
      preview?.();
    }
    search.current = { q: '', at: 0 };
  };
  const openList = () => {
    toggle(true);
    point(current.id);
  };
  const move = (o: Option) => {
    if (!o.disabled) {
      point(o.id);
      preview?.(o);
    }
  };
  const pick = (o: Option) => {
    if (o.disabled) return;
    change(o.id);
    close();
    anchor.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (!open) return;
    const button = anchor.current!,
      menu = list.current!;
    // Safari leaves a clicked button unfocused. Keep keyboard navigation and outside dismissal aligned.
    button.focus({ preventScroll: true });
    const position = () => {
      const r = button.getBoundingClientRect();
      const roomBelow = window.innerHeight - r.bottom - 16;
      const above = roomBelow < Math.min(menu.scrollHeight, 320) && r.top > roomBelow;
      const width = Math.min(window.innerWidth - 24, Math.max(r.width, people ? 294 : 246));
      Object.assign(menu.style, {
        width: width + 'px',
        left: Math.max(12, Math.min(window.innerWidth - width - 12, r.right - width)) + 'px',
        maxHeight: Math.max(106, Math.min(398, above ? r.top - 16 : roomBelow)) + 'px',
        bottom: above ? window.innerHeight - r.top + 6 + 'px' : 'auto',
        top: above ? 'auto' : r.bottom + 6 + 'px',
      });
    };
    position();
    window.addEventListener('scroll', position, true);
    window.addEventListener('resize', position);
    return () => {
      window.removeEventListener('scroll', position, true);
      window.removeEventListener('resize', position);
    };
  }, [open, people]);
  useEffect(() => {
    if (open) list.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);
  const key = (e: React.KeyboardEvent) => {
    const allowed = options.filter((o) => !o.disabled);
    if (!allowed.length) return;
    const k = e.key;
    const index = allowed.findIndex((o) => o.id === active);
    if (k === 'Tab') {
      close();
      return;
    }
    if (k === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      if (open && choice) pick(choice);
      else openList();
      return;
    }
    let next: Option | undefined;
    if (k === 'ArrowDown' || k === 'ArrowUp')
      next = open
        ? allowed[(index + (k === 'ArrowUp' ? -1 : 1) + allowed.length) % allowed.length]
        : current.disabled
          ? allowed[0]
          : current;
    else if (k === 'Home') next = allowed[0];
    else if (k === 'End') next = allowed.at(-1);
    else if (k.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const now = Date.now();
      const q = (now - search.current.at < 700 ? search.current.q : '') + k.toLowerCase();
      search.current = { q, at: now };
      next = allowed.find((o) => o.name.toLowerCase().startsWith(q));
    }
    if (next) {
      e.preventDefault();
      toggle(true);
      move(next);
    }
  };
  const sign = (o: Option) =>
    people ? (
      o.id ? (
        <Portrait size={34} id={o.id} name={o.name} />
      ) : (
        <Icon name="ramp" size={20} />
      )
    ) : (
      <Icon name="due" size={20} />
    );
  return (
    <div className="pick">
      <button
        ref={anchor}
        type="button"
        role="combobox"
        className="pick-trigger"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? id + options.indexOf(choice!) : undefined}
        disabled={disabled}
        onKeyDown={key}
        onClick={() => (open ? close() : openList())}
        onBlur={close}
      >
        {sign(current)}
        <span title={current.name}>{current.name}</span>
        <Icon name="chevron" />
      </button>
      {open && (
        <div
          id={id}
          ref={list}
          className="pick-list"
          role="listbox"
          aria-label={label}
          onMouseDown={(e) => e.preventDefault()}
        >
          {options.map((o, i) => (
            <div
              key={o.id}
              id={id + i}
              role="option"
              aria-label={o.name}
              aria-description={o.detail}
              aria-disabled={!!o.disabled}
              aria-selected={value === o.id}
              data-current={active === o.id}
              onMouseMove={() => {
                if (o.id !== active) move(o);
              }}
              onClick={() => pick(o)}
            >
              {sign(o)}
              <div>
                {o.name}
                {o.detail && <small>{o.detail}</small>}
              </div>
              {o.id === value && <Icon name="check" size={20} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
