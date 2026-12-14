import React from 'react';
import { createRoot } from 'react-dom/client';
import '@design/tokens.css';
import '@design/components.css';
import { App } from './App';
import { enableTheme } from './bridge/api';

void enableTheme();
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
