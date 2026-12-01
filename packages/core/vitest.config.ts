import { defineConfig } from 'vitest/config';

export default defineConfig({
  ssr: { resolve: { conditions: ['@gac/source'] } },
  test: { include: ['src/**/*.spec.ts'] },
});
