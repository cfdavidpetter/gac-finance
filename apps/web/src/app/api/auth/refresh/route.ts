import type { TokenSetResponse } from '@gac/contracts';
import { NextResponse, type NextRequest } from 'next/server';
import { callApi, isError } from '@/lib/server/api-client';
import { clientIpOf, traceIdOf } from '@/lib/server/bff';
import { clearSession, readRefreshToken, writeSession } from '@/lib/server/session';
import { safeNextPath } from '@/lib/safe-redirect';
import { REFRESH_TOKEN_COOKIE } from '@/lib/session-cookies';

/**
 * Renews the session and sends the browser back to `next`. Server Components cannot write cookies, so a
 * page whose access token expired redirects here. Without a valid refresh token, goes to the sign in page.
 */
export async function GET(request: NextRequest) {
  const next = safeNextPath(request.nextUrl.searchParams.get('next'));
  const refreshToken = await readRefreshToken(request.cookies.get(REFRESH_TOKEN_COOKIE)?.value);

  if (refreshToken) {
    const refreshed = await callApi<TokenSetResponse>('/auth/refresh', {
      method: 'POST',
      body: { refreshToken },
      traceId: traceIdOf(request),
      clientIp: clientIpOf(request),
    });
    if (!isError(refreshed)) {
      const response = NextResponse.redirect(new URL(next, request.url), 303);
      await writeSession(response, refreshed.body as TokenSetResponse);
      return response;
    }
  }

  const signIn = new URL('/signin', request.url);
  signIn.searchParams.set('next', next);
  const response = NextResponse.redirect(signIn, 303);
  clearSession(response);
  return response;
}
