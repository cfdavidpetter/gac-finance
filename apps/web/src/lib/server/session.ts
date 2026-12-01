import 'server-only';
import type { TokenSetResponse } from '@gac/contracts';
import { sealData, unsealData } from 'iron-session';
import type { NextResponse } from 'next/server';
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from '../session-cookies';
import { serverConfig } from './config';

type RefreshSeal = { refreshToken?: string };

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: serverConfig().secureCookies,
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
  };
}

/**
 * Stores the session in two httpOnly cookies, written on the route handler response:
 * - access token: short lived, sent to the API as Bearer;
 * - refresh token: encrypted (iron-session), never readable by the browser's JS.
 */
export async function writeSession(response: NextResponse, tokens: TokenSetResponse): Promise<void> {
  const { sessionPassword } = serverConfig();
  const sealed = await sealData({ refreshToken: tokens.refreshToken } satisfies RefreshSeal, {
    password: sessionPassword,
    ttl: tokens.refreshExpiresIn,
  });
  response.cookies.set(ACCESS_TOKEN_COOKIE, tokens.accessToken, cookieOptions(tokens.expiresIn));
  response.cookies.set(REFRESH_TOKEN_COOKIE, sealed, cookieOptions(tokens.refreshExpiresIn));
}

export function clearSession(response: NextResponse): void {
  response.cookies.set(ACCESS_TOKEN_COOKIE, '', cookieOptions(0));
  response.cookies.set(REFRESH_TOKEN_COOKIE, '', cookieOptions(0));
}

/** Decrypts the refresh token cookie. Returns null when missing, tampered with or expired. */
export async function readRefreshToken(sealed: string | undefined): Promise<string | null> {
  if (!sealed) return null;
  try {
    const data = await unsealData<RefreshSeal>(sealed, { password: serverConfig().sessionPassword });
    return data.refreshToken ?? null;
  } catch {
    return null;
  }
}
