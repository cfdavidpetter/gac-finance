import 'server-only';
import { ErrorCodes, type ErrorResponse, type TokenSetResponse, type UserResponse } from '@gac/contracts';
import { type NextRequest, NextResponse } from 'next/server';
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from '../session-cookies';
import { type ApiResult, callApi, isError } from './api-client';
import { clearSession, readRefreshToken, writeSession } from './session';
import { newTraceId } from './trace';

const TRACE_ID = /^[\w-]{8,64}$/;

/** Reuses a well-formed x-trace-id from the caller, otherwise starts a new one. */
export function traceIdOf(request: Request): string {
  const incoming = request.headers.get('x-trace-id');
  return incoming && TRACE_ID.test(incoming) ? incoming : newTraceId();
}

/**
 * Client address: first entry of X-Forwarded-For. Next fills it with the socket address when absent; in
 * production the edge proxy must overwrite it, otherwise a client could send its own value.
 */
export function clientIpOf(request: Request): string | undefined {
  const first = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return first || undefined;
}

/** `?a=...&b=...` with only the allowed names that have a value, or nothing: the API never sees anything else. */
export function forwardedQuery(request: NextRequest, names: string[]): string {
  const query = new URLSearchParams();
  for (const name of names) {
    const value = request.nextUrl.searchParams.get(name);
    if (value) query.set(name, value);
  }
  const text = query.toString();
  return text ? `?${text}` : '';
}

/** The browser's Idempotency-Key, unchanged, for the API to deduplicate retries. */
export function idempotencyHeader(request: Request): Record<string, string> {
  const key = request.headers.get('idempotency-key');
  return key ? { 'idempotency-key': key } : {};
}

export function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });
}

/** The API's answer as it came: JSON, or a file with its type and name. */
function relay(result: ApiResult<unknown>): NextResponse {
  if (!result.download) return json(result.body, result.status);
  const headers: Record<string, string> = { 'content-type': result.download.contentType, 'cache-control': 'no-store' };
  if (result.download.disposition) headers['content-disposition'] = result.download.disposition;
  return new NextResponse(result.download.bytes as BodyInit, { status: result.status, headers });
}

/** Reads a JSON body. Returns null when the body is not valid JSON. */
export async function readJson(request: Request): Promise<unknown | null> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function invalidJson(traceId: string): NextResponse {
  const body: ErrorResponse = { statusCode: 400, traceId, errors: [{ code: ErrorCodes.VALIDATION_ERROR, message: 'Invalid JSON body' }] };
  return json(body, 400);
}

/**
 * Turns a token set into a browser session: loads the profile with the new access token and, only if
 * that works, writes the session cookies. API errors pass through unchanged (same envelope and code).
 */
export async function establishSession(tokens: TokenSetResponse, traceId: string, status: number): Promise<NextResponse> {
  const me = await callApi<UserResponse>('/me', { accessToken: tokens.accessToken, traceId });
  if (isError(me)) return json(me.body, me.status);

  const response = json(me.body, status);
  await writeSession(response, tokens);
  return response;
}

type UserCall = { method?: 'GET' | 'POST'; body?: unknown; headers?: Record<string, string> };

/**
 * Calls the API on behalf of the signed-in browser and relays the answer. When the access token is missing
 * or expired, renews the session once with the refresh token, retries, and writes the new cookies.
 * Without a usable session, answers 401 and clears the cookies, so the client goes to sign in.
 */
export async function callApiAsUser(request: NextRequest, path: string, call: UserCall = {}): Promise<NextResponse> {
  const traceId = traceIdOf(request);
  const accessToken = request.cookies.get(ACCESS_TOKEN_COOKIE)?.value;

  if (accessToken) {
    const result = await callApi(path, { ...call, accessToken, traceId });
    if (result.status !== 401) return relay(result);
  }

  const refreshToken = await readRefreshToken(request.cookies.get(REFRESH_TOKEN_COOKIE)?.value);
  const refreshed = refreshToken
    ? await callApi<TokenSetResponse>('/auth/refresh', { method: 'POST', body: { refreshToken }, traceId, clientIp: clientIpOf(request) })
    : null;
  if (!refreshed || isError(refreshed)) {
    const body: ErrorResponse = { statusCode: 401, traceId, errors: [{ code: ErrorCodes.INVALID_REFRESH_TOKEN, message: 'Session expired' }] };
    const response = json(body, 401);
    clearSession(response);
    return response;
  }

  const tokens = refreshed.body as TokenSetResponse;
  const result = await callApi(path, { ...call, accessToken: tokens.accessToken, traceId });
  const response = relay(result);
  await writeSession(response, tokens);
  return response;
}
