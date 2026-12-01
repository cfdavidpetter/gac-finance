import { NextResponse, type NextRequest } from 'next/server';
import { callApi } from '@/lib/server/api-client';
import { traceIdOf } from '@/lib/server/bff';
import { clearSession, readRefreshToken } from '@/lib/server/session';
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from '@/lib/session-cookies';

/** Ends the session in Keycloak (best effort) and always clears the browser cookies. */
export async function POST(request: NextRequest) {
  const accessToken = request.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
  const refreshToken = await readRefreshToken(request.cookies.get(REFRESH_TOKEN_COOKIE)?.value);

  if (accessToken && refreshToken) {
    await callApi('/auth/signout', { method: 'POST', body: { refreshToken }, accessToken, traceId: traceIdOf(request) });
  }

  const response = new NextResponse(null, { status: 204 });
  clearSession(response);
  return response;
}
