// /kit: the Locum kit inside Jira, every component in every state and the composed screens,
// for comparison with the static kit (design/kit/index.html). Built only from ../../kit.
import { useState } from 'react';
import '../../kit';
import '@design/kit/kit.css';
import './kit-page.css';
import { Button, Logo } from '../../kit';
import { Brand, Controls, Tokens } from './controls';
import { TheSlip } from './object';
import { KitScreens } from './screens';

const NAV: [string, string][] = [
  ['brand', 'Brand'], ['tokens', 'Tokens'], ['controls', 'Controls'], ['object', 'The slip'],
  ['screen-home', 'Board'], ['screen-markout', 'Mark out'], ['screen-switch', 'Switchboard'], ['screen-threads', 'Replies'],
  ['screen-panel', 'Issue panel'], ['screen-handoff', 'Before you go'], ['screen-brief', 'Return'], ['screen-empty', 'Empty site'],
];

const isDark = () => {
  const r = document.documentElement;
  return r.getAttribute('data-theme') === 'dark' || (r.getAttribute('data-theme') !== 'light' && r.getAttribute('data-color-mode') === 'dark');
};

export default function KitPage() {
  const [dark, setDark] = useState(isDark);
  const toggle = () => {
    const next = !dark;
    const r = document.documentElement;
    r.setAttribute('data-theme', next ? 'dark' : 'light');
    r.setAttribute('data-color-mode', next ? 'dark' : 'light');
    setDark(next);
  };
  return (
    <div className="lc-root">
      <header className="kit-top">
        <span className="kit-logo" aria-label="Locum"><Logo /></span>
        <nav aria-label="Kit sections">
          {NAV.map(([id, label]) => (
            <a key={id} href={`#${id}`} onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
              {label}
            </a>
          ))}
        </nav>
        <Button compact aria-pressed={dark} onClick={toggle}>{dark ? 'Light theme' : 'Dark theme'}</Button>
      </header>
      <main className="kit-main">
        <Brand />
        <Tokens />
        <Controls />
        <TheSlip />
        <KitScreens />
      </main>
    </div>
  );
}
