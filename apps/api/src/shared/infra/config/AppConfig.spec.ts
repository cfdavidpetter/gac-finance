import { describe, expect, it } from 'vitest';
import { AppConfig } from './AppConfig.js';

const validEnv = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  KEYCLOAK_URL: 'http://keycloak:8080/',
  KEYCLOAK_ISSUER: 'http://localhost:8080/realms/gac-finance/',
  KEYCLOAK_REALM: 'gac-finance',
  KEYCLOAK_AUDIENCE: 'gac-finance-api',
  KEYCLOAK_CLIENT_ID: 'gac-finance-api',
  KEYCLOAK_CLIENT_SECRET: 'secret',
  KEYCLOAK_ADMIN_CLIENT_ID: 'gac-finance-admin',
  KEYCLOAK_ADMIN_CLIENT_SECRET: 'admin-secret',
};

describe('AppConfig', () => {
  it('applies defaults and strips trailing slashes from URLs', () => {
    const config = AppConfig.fromEnv(validEnv);
    expect(config.port).toBe(3333);
    expect(config.httpTimeoutMs).toBe(5000);
    expect(config.keycloak.url).toBe('http://keycloak:8080');
    expect(config.keycloak.issuer).toBe('http://localhost:8080/realms/gac-finance');
  });

  it('coerces numeric variables', () => {
    expect(AppConfig.fromEnv({ ...validEnv, PORT: '4000' }).port).toBe(4000);
  });

  it('has conservative rate limits and does not trust proxies by default', () => {
    const config = AppConfig.fromEnv(validEnv);
    expect(config.rateLimits).toEqual({
      signin: { limit: 10, windowSeconds: 60 },
      signup: { limit: 5, windowSeconds: 600 },
      refresh: { limit: 30, windowSeconds: 60 },
    });
    expect(config.trustProxy).toBe(false);
  });

  it('parses rate limits as <limit>/<seconds>', () => {
    expect(AppConfig.fromEnv({ ...validEnv, RATE_LIMIT_SIGNIN: '3/30' }).rateLimits.signin).toEqual({ limit: 3, windowSeconds: 30 });
    expect(() => AppConfig.fromEnv({ ...validEnv, RATE_LIMIT_SIGNUP: '5 per minute' })).toThrow(/RATE_LIMIT_SIGNUP/);
  });

  it.each([
    ['true', true],
    ['false', false],
    ['loopback', 'loopback'],
    ['10.0.0.0/8, 127.0.0.1', '10.0.0.0/8, 127.0.0.1'],
  ])('parses TRUST_PROXY=%j', (value, expected) => {
    expect(AppConfig.fromEnv({ ...validEnv, TRUST_PROXY: value }).trustProxy).toEqual(expected);
  });

  it('lists every invalid variable', () => {
    const { DATABASE_URL: _, ...missingDb } = validEnv;
    expect(() => AppConfig.fromEnv({ ...missingDb, KEYCLOAK_URL: 'not a url' })).toThrow(
      /DATABASE_URL[\s\S]*KEYCLOAK_URL|KEYCLOAK_URL[\s\S]*DATABASE_URL/,
    );
  });
});
