import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { envelope, fakeFetch } from '@/test/fake-api';
import { sessionCookies, TEST_API_URL, tokens, user, useTestServerEnv } from '@/test/server-env';
import { GET as refresh } from './refresh/route';
import { POST as signIn } from './signin/route';
import { POST as signOut } from './signout/route';
import { POST as signUp } from './signup/route';

const WEB = 'http://web.test';

function post(path: string, body?: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`${WEB}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  useTestServerEnv();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('POST /api/auth/signin', () => {
  it('signs in, loads the profile with the new token and opens the session', async () => {
    const api = fakeFetch().reply({ status: 200, body: tokens }, { status: 200, body: user });

    const res = await signIn(post('/api/auth/signin', { email: 'ana@gac.dev', password: 'Secret123' }, { 'x-trace-id': 'trace-abc-123' }));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual(user);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(api.calls[0]).toMatchObject({
      url: `${TEST_API_URL}/auth/signin`,
      method: 'POST',
      body: { email: 'ana@gac.dev', password: 'Secret123' },
      headers: { 'x-trace-id': 'trace-abc-123' },
    });
    expect(api.calls[1]).toMatchObject({ url: `${TEST_API_URL}/me`, headers: { authorization: 'Bearer access-1' } });
    expect(res.cookies.get('gac_at')?.value).toBe('access-1');
    expect(res.cookies.get('gac_rt')?.value).toBeTruthy();
  });

  it('starts a trace when the caller sends none, and hands it to the API as traceparent', async () => {
    const api = fakeFetch().reply({ status: 200, body: tokens }, { status: 200, body: user });

    await signIn(post('/api/auth/signin', { email: 'ana@gac.dev', password: 'Secret123' }));

    const traceId = api.calls[0]?.headers['x-trace-id'];
    expect(traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(api.calls[0]?.headers.traceparent).toMatch(new RegExp(`^00-${traceId}-[0-9a-f]{16}-01$`));
    // The profile load belongs to the same trace.
    expect(api.calls[1]?.headers['x-trace-id']).toBe(traceId);
  });

  it('forwards the client address (first X-Forwarded-For entry) for per-client rate limiting', async () => {
    const api = fakeFetch().reply({ status: 200, body: tokens }, { status: 200, body: user });
    await signIn(post('/api/auth/signin', { email: 'ana@gac.dev', password: 'Secret123' }, { 'x-forwarded-for': '198.51.100.7, 10.0.0.2' }));
    expect(api.calls[0]?.headers['x-forwarded-for']).toBe('198.51.100.7');
  });

  it('passes a 429 from the API through, with its code', async () => {
    fakeFetch().reply({ status: 429, body: envelope(429, 'TOO_MANY_REQUESTS') });
    const res = await signIn(post('/api/auth/signin', { email: 'ana@gac.dev', password: 'x' }));
    expect(res.status).toBe(429);
    await expect(res.json()).resolves.toMatchObject({ errors: [{ code: 'TOO_MANY_REQUESTS' }] });
  });

  it('passes API errors through unchanged and opens no session', async () => {
    fakeFetch().reply({ status: 401, body: envelope(401, 'INVALID_CREDENTIALS') });
    const res = await signIn(post('/api/auth/signin', { email: 'ana@gac.dev', password: 'wrong' }));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual(envelope(401, 'INVALID_CREDENTIALS'));
    expect(res.cookies.get('gac_at')).toBeUndefined();
  });

  it('opens no session when the profile cannot be loaded (USER_NOT_PROVISIONED)', async () => {
    fakeFetch().reply({ status: 200, body: tokens }, { status: 401, body: envelope(401, 'USER_NOT_PROVISIONED') });
    const res = await signIn(post('/api/auth/signin', { email: 'ana@gac.dev', password: 'Secret123' }));
    expect(res.status).toBe(401);
    expect(res.cookies.get('gac_at')).toBeUndefined();
  });

  it('answers 503 API_UNAVAILABLE when the API cannot be reached', async () => {
    fakeFetch().reply(new TypeError('fetch failed'));
    const res = await signIn(post('/api/auth/signin', { email: 'ana@gac.dev', password: 'x' }));
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toMatchObject({ errors: [{ code: 'API_UNAVAILABLE' }] });
  });

  it('answers 400 for a malformed body without calling the API', async () => {
    const api = fakeFetch();
    const res = await signIn(post('/api/auth/signin', '{"email":'));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ errors: [{ code: 'VALIDATION_ERROR' }] });
    expect(api.calls).toEqual([]);
  });
});

describe('POST /api/auth/signup', () => {
  const body = { email: 'ana@gac.dev', password: 'Secret123', firstName: 'Ana', lastName: 'Souza' };

  it('creates the account, signs in and opens the session (201)', async () => {
    const api = fakeFetch().reply({ status: 201, body: user }, { status: 200, body: tokens }, { status: 200, body: user });

    const res = await signUp(post('/api/auth/signup', body));

    expect(res.status).toBe(201);
    await expect(res.json()).resolves.toEqual(user);
    expect(api.calls.map((c) => c.url)).toEqual([`${TEST_API_URL}/auth/signup`, `${TEST_API_URL}/auth/signin`, `${TEST_API_URL}/me`]);
    expect(api.calls[1]?.body).toEqual({ email: 'ana@gac.dev', password: 'Secret123' });
    expect(res.cookies.get('gac_at')?.value).toBe('access-1');
  });

  it('forwards the client address on both the sign up and the automatic sign in', async () => {
    const api = fakeFetch().reply({ status: 201, body: user }, { status: 200, body: tokens }, { status: 200, body: user });
    await signUp(post('/api/auth/signup', body, { 'x-forwarded-for': '198.51.100.7' }));
    expect(api.calls.slice(0, 2).map((c) => c.headers['x-forwarded-for'])).toEqual(['198.51.100.7', '198.51.100.7']);
  });

  it('passes a sign up error through (409 EMAIL_ALREADY_REGISTERED) without signing in', async () => {
    const api = fakeFetch().reply({ status: 409, body: envelope(409, 'EMAIL_ALREADY_REGISTERED') });
    const res = await signUp(post('/api/auth/signup', body));
    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toMatchObject({ errors: [{ code: 'EMAIL_ALREADY_REGISTERED' }] });
    expect(api.calls).toHaveLength(1);
  });

  it('still answers 201 without a session when the automatic sign in fails', async () => {
    fakeFetch().reply({ status: 201, body: user }, { status: 503, body: envelope(503, 'IDENTITY_PROVIDER_UNAVAILABLE') });
    const res = await signUp(post('/api/auth/signup', body));
    expect(res.status).toBe(201);
    expect(res.cookies.get('gac_at')).toBeUndefined();
  });
});

describe('POST /api/auth/signout', () => {
  it('revokes the session in the API and clears the cookies', async () => {
    const api = fakeFetch().reply({ status: 204 });
    const res = await signOut(post('/api/auth/signout', undefined, { cookie: await sessionCookies() }));

    expect(res.status).toBe(204);
    expect(api.calls[0]).toMatchObject({
      url: `${TEST_API_URL}/auth/signout`,
      body: { refreshToken: 'refresh-1' },
      headers: { authorization: 'Bearer access-1' },
    });
    expect(res.cookies.get('gac_at')).toMatchObject({ value: '', maxAge: 0 });
    expect(res.cookies.get('gac_rt')).toMatchObject({ value: '', maxAge: 0 });
  });

  it('clears the cookies even when the API fails', async () => {
    fakeFetch().reply(new TypeError('fetch failed'));
    const res = await signOut(post('/api/auth/signout', undefined, { cookie: await sessionCookies() }));
    expect(res.status).toBe(204);
    expect(res.cookies.get('gac_rt')).toMatchObject({ value: '', maxAge: 0 });
  });

  it('does not call the API without a session', async () => {
    const api = fakeFetch();
    const res = await signOut(post('/api/auth/signout'));
    expect(res.status).toBe(204);
    expect(api.calls).toEqual([]);
  });
});

describe('GET /api/auth/refresh', () => {
  function get(query: string, cookie?: string) {
    return new NextRequest(`${WEB}/api/auth/refresh${query}`, { headers: cookie ? { cookie } : {} });
  }

  it('renews the session and goes back to `next`', async () => {
    const api = fakeFetch().reply({ status: 200, body: { ...tokens, accessToken: 'access-2' } });
    const res = await refresh(get('?next=%2Fhome%3Ftab%3D1', await sessionCookies()));

    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(`${WEB}/home?tab=1`);
    expect(api.calls[0]).toMatchObject({ url: `${TEST_API_URL}/auth/refresh`, body: { refreshToken: 'refresh-1' } });
    expect(res.cookies.get('gac_at')?.value).toBe('access-2');
  });

  it('goes to /signin and clears the cookies when the refresh token is rejected', async () => {
    fakeFetch().reply({ status: 401, body: envelope(401, 'INVALID_REFRESH_TOKEN') });
    const res = await refresh(get('?next=/home', await sessionCookies()));
    expect(res.headers.get('location')).toBe(`${WEB}/signin?next=%2Fhome`);
    expect(res.cookies.get('gac_rt')).toMatchObject({ value: '', maxAge: 0 });
  });

  it('goes to /signin without calling the API when there is no refresh cookie', async () => {
    const api = fakeFetch();
    const res = await refresh(get('?next=/home'));
    expect(res.headers.get('location')).toBe(`${WEB}/signin?next=%2Fhome`);
    expect(api.calls).toEqual([]);
  });

  it('never redirects outside the app', async () => {
    fakeFetch().reply({ status: 200, body: tokens });
    const res = await refresh(get('?next=//evil.com', await sessionCookies()));
    expect(res.headers.get('location')).toBe(`${WEB}/home`);
  });
});
