// Issue panel shell: «Anna is out; Ben covers this» and the context. The cover builder fills Panel.tsx.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '@design/tokens.css';
import '@design/components.css';
import { enableTheme } from '@app/bridge/api';
import { Panel } from './Panel';

void enableTheme();
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Panel />
  </React.StrictMode>,
);
