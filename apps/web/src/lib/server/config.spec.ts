import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetServerConfig, serverConfig } from './config';

function withEnv(env: Record<string, string | undefined>) {
  vi.stubEnv('API_URL', 'http://api:3333/');
  vi.stubEnv('SESSION_PASSWORD', 'a-session-password-with-at-least-32-chars');
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  resetServerConfig();
  return serverConfig();
}

afterEach(() => {
  vi.unstubAllEnvs();
  resetServerConfig();
});

describe('serverConfig', () => {
  it('strips the trailing slash of the API URL', () => {
    expect(withEnv({}).apiUrl).toBe('http://api:3333');
  });

  it.each([
    [{ NODE_ENV: 'production' }, true],
    [{ NODE_ENV: 'development' }, false],
    [{ NODE_ENV: 'production', COOKIE_SECURE: 'false' }, false],
    [{ NODE_ENV: 'development', COOKIE_SECURE: 'true' }, true],
  ])('secure cookies for %j: %s', (env, expected) => {
    expect(withEnv(env).secureCookies).toBe(expected);
  });

  it('rejects a short session password', () => {
    expect(() => withEnv({ SESSION_PASSWORD: 'short' })).toThrow(/SESSION_PASSWORD/);
  });
});
