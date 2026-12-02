import type { ErrorResponse } from '@gac/contracts';

/** Error answered by the BFF, carrying the stable code from the API envelope. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
    readonly traceId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Browser-side GET to the BFF (same origin). Throws ApiError for non-2xx answers. */
export function getJson<T>(url: string): Promise<T> {
  return request<T>(url, { method: 'GET' });
}

/** Browser-side POST to the BFF (same origin). Throws ApiError for non-2xx answers. */
export function postJson<T>(url: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  return request<T>(url, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** A file served by the BFF, with the name its content-disposition gives (or `fallbackName`). */
export async function getFile(url: string, fallbackName: string): Promise<{ blob: Blob; name: string }> {
  const response = await send(url, { method: 'GET' });
  if (!response.ok) throw errorOf(response, safeJson(await response.text()));
  const name = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName;
  return { blob: await response.blob(), name };
}

async function request<T>(url: string, init: RequestInit): Promise<T> {
  const response = await send(url, init);
  const text = await response.text();
  const data = text ? safeJson(text) : undefined;
  if (!response.ok) throw errorOf(response, data);
  return data as T;
}

async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new ApiError(0, undefined, 'network error');
  }
}

function errorOf(response: Response, data: unknown): ApiError {
  const envelope = data as Partial<ErrorResponse> | undefined;
  const first = envelope?.errors?.[0];
  return new ApiError(response.status, first?.code, first?.message ?? response.statusText, envelope?.traceId);
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
