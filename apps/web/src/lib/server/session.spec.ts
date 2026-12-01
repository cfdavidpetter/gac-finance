import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { tokens, useTestServerEnv } from '@/test/server-env';
import { resetServerConfig } from './config';
import { clearSession, readRefreshToken, writeSession } from './session';

beforeEach(() => {
  useTestServerEnv();
});

describe('session cookies', () => {
  it('stores the access token as is and the refresh token encrypted, both httpOnly', async () => {
    const response = NextResponse.json({});
    await writeSession(response, tokens);

    const access = response.cookies.get('gac_at');
    const refresh = response.cookies.get('gac_rt');
    expect(access).toMatchObject({ value: 'access-1', httpOnly: true, sameSite: 'lax', path: '/', maxAge: 300 });
    expect(refresh).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/', maxAge: 1800 });
    expect(refresh?.value).not.toContain('refresh-1');

    await expect(readRefreshToken(refresh?.value)).resolves.toBe('refresh-1');
  });

  it('readRefreshToken returns null for a missing or tampered cookie', async () => {
    await expect(readRefreshToken(undefined)).resolves.toBeNull();
    await expect(readRefreshToken('Fe26.2**garbage')).resolves.toBeNull();
  });

  it('readRefreshToken returns null for a cookie sealed with another password', async () => {
    const response = NextResponse.json({});
    await writeSession(response, tokens);
    const sealed = response.cookies.get('gac_rt')?.value;

    process.env.SESSION_PASSWORD = 'another-session-password-with-32-chars';
    resetServerConfig();
    await expect(readRefreshToken(sealed)).resolves.toBeNull();
  });

  it('clearSession expires both cookies', () => {
    const response = NextResponse.json({});
    clearSession(response);
    expect(response.cookies.get('gac_at')).toMatchObject({ value: '', maxAge: 0 });
    expect(response.cookies.get('gac_rt')).toMatchObject({ value: '', maxAge: 0 });
  });
});
