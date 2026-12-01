import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const src = fileURLToPath(new URL('./src', import.meta.url));

const shared = {
  plugins: [react()],
  resolve: {
    alias: {
      '@': src,
      // Server-only modules are tested directly in Node, outside React Server Components.
      'server-only': fileURLToPath(new URL('./node_modules/server-only/empty.js', import.meta.url)),
    },
    conditions: ['@gac/source'],
  },
  // Workspace packages resolve to their TypeScript source, so tests need no build step.
  ssr: { resolve: { conditions: ['@gac/source'] } },
};

export default defineConfig({
  test: {
    projects: [
      { ...shared, test: { name: 'node', environment: 'node', include: ['src/**/*.spec.ts'] } },
      {
        ...shared,
        test: { name: 'dom', environment: 'jsdom', include: ['src/**/*.spec.tsx'], setupFiles: ['./src/test/setup-dom.ts'] },
      },
    ],
  },
});
