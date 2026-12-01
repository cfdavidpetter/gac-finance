import { describe, expect, it } from 'vitest';
import { safeNextPath } from './safe-redirect';

describe('safeNextPath', () => {
  it.each(['/home', '/home?tab=1', '/operations/123'])('keeps the same-origin path %s', (path) => {
    expect(safeNextPath(path)).toBe(path);
  });

  it.each([null, undefined, '', 'home', '//evil.com', '/\\evil.com', 'https://evil.com', '/api/auth/refresh'])(
    'falls back to /home for %j',
    (path) => {
      expect(safeNextPath(path)).toBe('/home');
    },
  );
});
