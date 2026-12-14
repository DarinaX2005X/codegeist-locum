import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// The issue panel (jira:issueContext): sources in static/panel, built with this folder's node_modules
// into static/panel/dist. `npm run build --prefix static/app` builds the app and then the panel.
const panel = path.resolve(__dirname, '../panel');
export default defineConfig({
  root: panel,
  plugins: [react()],
  base: './',
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, '../../src/shared'),
      '@design': path.resolve(__dirname, '../../design'),
      '@app': path.resolve(__dirname, 'src'),
      react: path.resolve(__dirname, 'node_modules/react'),
      'react-dom': path.resolve(__dirname, 'node_modules/react-dom'),
      '@forge/bridge': path.resolve(__dirname, 'node_modules/@forge/bridge'),
    },
    dedupe: ['react', 'react-dom', '@forge/bridge'],
  },
  server: { fs: { allow: [path.resolve(__dirname, '../..')] } },
  build: { outDir: path.join(panel, 'dist'), emptyOutDir: true, assetsInlineLimit: 0 },
});
