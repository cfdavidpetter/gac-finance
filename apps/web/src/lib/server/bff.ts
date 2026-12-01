import 'server-only';
import { randomUUID } from 'node:crypto';
import { ErrorCodes, type ErrorResponse, type TokenSetResponse, type UserResponse } from '@gac/contracts';
import { NextResponse } from 'next/server';
import { callApi, isError } from './api-client';
import { writeSession } from './session';

const TRACE_ID = /^[\w-]{8,64}$/;

/** Reuses a well-formed x-trace-id from the caller, otherwise starts a new one. */
export function traceIdOf(request: Request): string {
  const incoming = request.headers.get('x-trace-id');
  return incoming && TRACE_ID.test(incoming) ? incoming : randomUUID();
}

/**
 * Client address: first entry of X-Forwarded-For. Next fills it with the socket address when absent; in
 * production the edge proxy must overwrite it, otherwise a client could send its own value.
 */
export function clientIpOf(request: Request): string | undefined {
  const first = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return first || undefined;
}

export function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });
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
