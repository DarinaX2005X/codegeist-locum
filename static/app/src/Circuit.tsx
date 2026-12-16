import React, { useEffect, useRef, useLayoutEffect } from 'react';
import { Icon } from './kit';
import { Portrait } from './Portrait';
import type { TopicRef, CoverAssignment } from '@shared/types';

export function Sheet({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby="sheet-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div>
        <div className="line">
          <h2 id="sheet-title">{title}</h2>
          <button className="close" aria-label="Close" onClick={close}>
            <Icon name="close" size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

type Lane = CoverAssignment;
type Props = {
  routes: Lane[];
  route: Lane;
  name: string;
  stamp: string;
  arrived: boolean;
  editable: boolean;
  person: (id: string | null) => string;
  action: string;
  choose: (t: TopicRef) => void;
  inspect: () => void;
  children: React.ReactNode;
};

function Wire({ y, active, back }: { y: number; active: boolean; back: boolean }) {
  const d = back ? 'M0 ' + y + ' C46 ' + y + ' 44 50 100 50' : 'M0 50 C54 50 54 ' + y + ' 100 ' + y;
  const box = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    if (!active) return;
    const svg = box.current!;
    const size = () => {
      const { width, height } = svg.getBoundingClientRect();
      if (!width || !height) return;
      const token = svg.querySelector('g > g');
      token?.setAttribute('transform', 'scale(' + 100 / width + ' ' + 100 / height + ')');
    };
    size();
    const observer = new ResizeObserver(size);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [active]);
  return (
    <svg ref={box} viewBox="0 0 100 100" preserveAspectRatio="none" className={active ? 'live' : ''}>
      <path d={d} className="sleeve" />
      <path d={d} className="cable" />
      {active && (
        <g className="signal">
          <animateMotion path={d} begin={back ? '0.44s' : '0s'} dur=".44s" fill="freeze" />
          <g>
            <rect
              x="-16"
              y="-12"
              width="32"
              height="24"
              rx="4"
              fill="#fff9e9"
              stroke="#103d32"
              strokeWidth="2"
            />
            <polyline points="-14,-9 0,2 14,-9" stroke="#103d32" strokeWidth="2" />
          </g>
        </g>
      )}
    </svg>
  );
}

export function Circuit({
  routes,
  route,
  name,
  stamp,
  arrived,
  editable,
  choose,
  inspect,
  children,
  person,
  action,
}: Props) {
  const first = 4 * Math.floor(routes.indexOf(route) / 4);
  const visible = routes.slice(first, first + 4);
  const index = visible.indexOf(route);
  const signal = route.evidence.find((e) => e.kind === 'similar-work');
  const why = !route.cover
    ? route.evidence.some((e) => e.kind === 'exclusivity')
      ? 'Only you worked on this'
      : route.changedByUser
        ? 'Your choice'
        : 'No stand-in'
    : signal?.value
      ? signal.value + ' similar ' + (signal.value === 1 ? 'item' : 'items')
      : route.topic === 'other'
        ? 'Covers other work'
        : route.changedByUser
          ? 'Your choice'
          : 'View evidence';
  const point = (i: number) => (100 * (i + 0.5)) / visible.length;
  return (
    <div className={route.cover ? 'patch' : 'patch held'} data-arrived={arrived}>
      <article className="request">{children}</article>
      <div className="wires" aria-hidden key={'in' + stamp}>
        {visible.map((r, i) => (
          <Wire key={r.topic} y={point(i)} active={r === route} back={false} />
        ))}
      </div>
      <div
        className="lanes"
        style={{ '--inset': 50 / visible.length + '%' } as React.CSSProperties}
        aria-label="Topics"
        role="group"
      >
        {visible.map((r) => (
          <button
            key={r.topic}
            className="node"
            title={r.topicName + ' · ' + person(r.cover)}
            aria-pressed={r === route}
            onClick={() => choose(r.topic)}
          >
            <span>{r.topicName}</span>
            <i aria-hidden>
              {r === route ? (
                <Icon name="routed" size={20} />
              ) : r.cover ? (
                <Portrait size={32} id={r.cover} name={person(r.cover)} />
              ) : (
                <Icon name="ramp" size={20} />
              )}
            </i>
          </button>
        ))}
      </div>
      <div className="wires output" aria-hidden key={'out' + stamp}>
        <Wire y={point(index)} active back />
      </div>
      <button
        className="destination"
        onClick={inspect}
        aria-haspopup="dialog"
        aria-label={'Cover for ' + route.topicName + ': ' + name}
      >
        <span className="action-kind">{action}</span>
        <span className="dial" key={stamp}>
          {route.cover ? <Portrait name={name} id={route.cover} size={176} /> : <Icon name="ramp" />}
        </span>
        <span className="who" aria-live="polite">
          <strong title={name}>{name}</strong>
          <small>{why}</small>
          <span>
            {editable ? 'Change stand-in' : 'View details'} <Icon name="chevron" />
          </span>
        </span>
      </button>
    </div>
  );
}
