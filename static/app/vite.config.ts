import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// Custom UI is served from a relative path inside Jira, so assets must be relative (base './').
// The kit (design/) and the shared contracts (src/shared/) live outside this folder and are bundled in.
export default defineConfig({
  plugins: [react()],
  base: './',
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, '../../src/shared'),
      '@design': path.resolve(__dirname, '../../design'),
    },
  },
  server: { fs: { allow: [path.resolve(__dirname, '../..')] } },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 0, // fonts stay files: Custom UI CSP allows same-origin assets
  },
});
