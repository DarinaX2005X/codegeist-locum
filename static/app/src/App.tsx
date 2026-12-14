// App shell: Jira-synced router and the route table. Owner: lead-tech.
// Screens are discovered, not listed: a builder adds static/app/src/screens/<route>/index.tsx with a default
// export and the route renders it. Nobody edits this file to add a screen.
import React, { Suspense, useEffect, useState, type ComponentType } from 'react';
import { Router, Routes, Route, Navigate, NavLink, useNavigate } from 'react-router-dom';
import { view } from '@forge/bridge';
import { ROUTES, type RouteName } from '@shared/types';

const LABELS: Record<RouteName, string> = {
  board: 'In/out board',
  'mark-out': 'Mark out',
  switchboard: 'Switchboard',
  'before-you-go': 'Before you go',
  return: 'While you were out',
  proof: 'Proof',
  sample: 'Sample team',
  ask: 'Ask Locum',
  kit: 'Kit',
};
const NAV: RouteName[] = ['board', 'switchboard', 'mark-out', 'before-you-go', 'return', 'proof', 'ask'];

const modules = import.meta.glob<{ default: ComponentType }>('./screens/*/index.tsx');
const screens = Object.fromEntries(
  Object.entries(modules).map(([file, load]) => [file.split('/')[2], React.lazy(load)]),
) as Partial<Record<RouteName, React.LazyExoticComponent<ComponentType>>>;

function NotBuilt({ name }: { name: RouteName }) {
  return (
    <section style={{ padding: 'var(--s-6)' }}>
      <h1 className="lc-heading">{LABELS[name]}</h1>
      <p className="lc-body" style={{ color: 'var(--color-text-quiet)' }}>This screen is being built.</p>
    </section>
  );
}

function Screen({ name }: { name: RouteName }) {
  const Comp = screens[name];
  if (!Comp) return <NotBuilt name={name} />;
  return (
    <Suspense fallback={null}>
      <Comp />
    </Suspense>
  );
}

/** Keeps the in-app route in Jira's URL, so a reload or a shared link opens the same screen. */
function useForgeHistory() {
  const [history, setHistory] = useState<any>(null);
  const [location, setLocation] = useState<any>(null);
  useEffect(() => {
    let off: (() => void) | undefined;
    view.createHistory().then((h: any) => {
      setHistory(h);
      setLocation(h.location);
      off = h.listen((l: any) => setLocation(l.location ?? l));
    }).catch(() => {
      // Outside Jira (local preview): an in-memory history.
      const mem = { location: { pathname: '/board', search: '', hash: '', state: null, key: 'default' }, push: () => {}, replace: () => {}, go: () => {}, listen: () => () => {} };
      setHistory(mem);
      setLocation(mem.location);
    });
    return () => off?.();
  }, []);
  return { history, location };
}

export function App() {
  const { history, location } = useForgeHistory();
  if (!history || !location) return null;
  return (
    <Router navigator={history} location={location}>
      <div className="locum-shell" style={{ minHeight: '100vh', background: 'var(--color-surface)', color: 'var(--color-text)', fontFamily: 'var(--font)' }}>
        <nav aria-label="Locum" style={{ display: 'flex', gap: 'var(--s-4)', padding: 'var(--s-3) var(--s-6)', borderBottom: '1px solid var(--color-line)' }}>
          {NAV.map((r) => (
            <NavLink key={r} to={`/${r}`} className="lc-link lc-link--quiet">{LABELS[r]}</NavLink>
          ))}
        </nav>
        <main>
          <Routes>
            {ROUTES.map((r) => (
              <Route key={r} path={`/${r}/*`} element={<Screen name={r} />} />
            ))}
            <Route path="*" element={<Navigate to="/board" replace />} />
          </Routes>
        </main>
      </div>
    </Router>
  );
}

export function useGo() {
  const navigate = useNavigate();
  return (route: RouteName, sub = '') => navigate(`/${route}${sub ? `/${sub}` : ''}`);
}
