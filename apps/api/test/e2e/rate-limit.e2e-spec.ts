import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp, uniqueEmail } from './support.js';

// Defaults: signin 10/min, refresh 30/min, signup 5/10min (TRUST_PROXY off in the e2e environment).
let t: TestApp;

beforeAll(async () => {
  t = await startApp();
});

afterAll(async () => {
  await t?.close();
});

const wrongSignIn = (ip: string, headers?: Record<string, string>) =>
  t.request({ method: 'POST', url: '/auth/signin', body: { email: uniqueEmail(), password: 'Wrong12345' }, ip, headers });

describe('rate limit on /auth', () => {
  it('blocks the 11th sign in from the same IP within a minute with 429 and Retry-After', async () => {
    const ip = '192.0.2.10';
    for (let i = 0; i < 10; i++) expect((await wrongSignIn(ip)).status).toBe(401);

    const blocked = await wrongSignIn(ip);
    expect(blocked.status).toBe(429);
    expect(blocked.body).toMatchObject({ statusCode: 429, errors: [{ code: 'TOO_MANY_REQUESTS' }] });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('counts each IP separately', async () => {
    for (let i = 0; i < 11; i++) await wrongSignIn('192.0.2.20');
    expect((await wrongSignIn('192.0.2.21')).status).toBe(401);
  });

  it('ignores X-Forwarded-For from an untrusted caller, so it cannot be used to dodge the limit', async () => {
    const ip = '192.0.2.30';
    for (let i = 0; i < 10; i++) await wrongSignIn(ip, { 'x-forwarded-for': `203.0.113.${i}` });
    expect((await wrongSignIn(ip, { 'x-forwarded-for': '203.0.113.99' })).status).toBe(429);
  });

  it('limits sign up separately (5 per 10 minutes)', async () => {
    const ip = '192.0.2.40';
    const invalid = { email: 'not-an-email', password: 'x', firstName: '', lastName: '' };
    for (let i = 0; i < 5; i++) {
      expect((await t.request({ method: 'POST', url: '/auth/signup', body: invalid, ip })).status).toBe(400);
    }
    expect((await t.request({ method: 'POST', url: '/auth/signup', body: invalid, ip })).status).toBe(429);
    // Sign in from the same IP is a different budget.
    expect((await wrongSignIn(ip)).status).toBe(401);
  });

  it('does not limit routes without a policy', async () => {
    for (let i = 0; i < 40; i++) {
      expect((await t.request({ method: 'GET', url: '/health/live', ip: '192.0.2.50' })).status).toBe(200);
    }
  });
});
