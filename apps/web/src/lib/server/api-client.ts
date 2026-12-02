import 'server-only';
import { ErrorCodes, type ErrorResponse } from '@gac/contracts';
import { serverConfig } from './config';
import { traceparentFor } from './trace';

/** `body` is the parsed JSON. Any other content (a CSV) comes in `download`, as the exact bytes and their headers. */
export type ApiResult<T> = {
  status: number;
  body: T | ErrorResponse;
  download?: { bytes: Uint8Array; contentType: string; disposition: string | null };
};

type ApiRequest = {
  method?: 'GET' | 'POST';
  body?: unknown;
  accessToken?: string;
  traceId?: string;
  /** Browser address, forwarded so the API can rate limit per client instead of per BFF. */
  clientIp?: string;
  headers?: Record<string, string>;
};

const TIMEOUT_MS = 10_000;

/** Calls the gac-finance API from the server. Never throws: an unreachable API becomes a 503 envelope. */
export async function callApi<T>(
  path: string,
  { method = 'GET', body, accessToken, traceId, clientIp, headers: extra }: ApiRequest = {},
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { ...extra, accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  if (traceId) {
    headers['x-trace-id'] = traceId;
    const traceparent = traceparentFor(traceId);
    if (traceparent) headers.traceparent = traceparent;
  }
  if (clientIp) headers['x-forwarded-for'] = clientIp;

  try {
    const response = await fetch(`${serverConfig().apiUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const contentType = response.headers.get('content-type') ?? '';
    if (response.ok && contentType && !contentType.includes('application/json')) {
      // Bytes, not text: decoding would drop the BOM a CSV needs for Excel to read its accents.
      const bytes = new Uint8Array(await response.arrayBuffer());
      return { status: response.status, body: undefined as T, download: { bytes, contentType, disposition: response.headers.get('content-disposition') } };
    }
    const text = await response.text();
    return { status: response.status, body: text ? (JSON.parse(text) as T | ErrorResponse) : (undefined as T) };
  } catch {
    return {
      status: 503,
      body: {
        statusCode: 503,
        traceId: traceId ?? '',
        errors: [{ code: ErrorCodes.API_UNAVAILABLE, message: 'API is unavailable' }],
      },
    };
  }
}

export function isError(result: ApiResult<unknown>): result is { status: number; body: ErrorResponse } {
  return result.status >= 400;
}
