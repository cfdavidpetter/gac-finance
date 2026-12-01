import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { envelope, fakeFetch } from '@/test/fake-api';
import { TEST_API_URL, user, useTestServerEnv } from '@/test/server-env';

const cookieJar = new Map<string, string>();

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined) }),
}));

// redirect() throws in Next; the tests read the target from the thrown error.
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const { getCurrentUser } = await import('./current-user');

beforeEach(() => {
  useTestServerEnv();
  cookieJar.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('getCurrentUser', () => {
  it('returns the user loaded with the access token', async () => {
    cookieJar.set('gac_at', 'access-1').set('gac_rt', 'sealed');
    const api = fakeFetch().reply({ status: 200, body: user });

    await expect(getCurrentUser('/home')).resolves.toEqual(user);
    expect(api.calls[0]).toMatchObject({ url: `${TEST_API_URL}/me`, headers: { authorization: 'Bearer access-1' } });
  });

  it('goes through the refresh route when the access token expired', async () => {
    cookieJar.set('gac_at', 'expired').set('gac_rt', 'sealed');
    fakeFetch().reply({ status: 401, body: envelope(401, 'INVALID_TOKEN') });
    await expect(getCurrentUser('/home')).rejects.toThrow('REDIRECT:/api/auth/refresh?next=%2Fhome');
  });

  it('goes through the refresh route when only the refresh cookie is left', async () => {
    cookieJar.set('gac_rt', 'sealed');
    const api = fakeFetch();
    await expect(getCurrentUser('/home')).rejects.toThrow('REDIRECT:/api/auth/refresh?next=%2Fhome');
    expect(api.calls).toEqual([]);
  });

  it('goes to /signin without a session', async () => {
    await expect(getCurrentUser('/home')).rejects.toThrow('REDIRECT:/signin?next=%2Fhome');
  });

  it('goes to /signin with the reason when the user is not provisioned (refreshing would loop)', async () => {
    cookieJar.set('gac_at', 'access-1').set('gac_rt', 'sealed');
    fakeFetch().reply({ status: 401, body: envelope(401, 'USER_NOT_PROVISIONED') });
    await expect(getCurrentUser('/home')).rejects.toThrow('REDIRECT:/signin?next=%2Fhome&reason=USER_NOT_PROVISIONED');
  });

  it('fails loudly on unexpected API errors', async () => {
    cookieJar.set('gac_at', 'access-1');
    fakeFetch().reply({ status: 500, body: envelope(500, 'UNKNOWN_ERROR') });
    await expect(getCurrentUser('/home')).rejects.toThrow(/HTTP 500/);
  });
});
