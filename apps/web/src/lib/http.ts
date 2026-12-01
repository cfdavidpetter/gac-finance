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

async function request<T>(url: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new ApiError(0, undefined, 'network error');
  }

  const text = await response.text();
  const data = text ? safeJson(text) : undefined;
  if (!response.ok) {
    const envelope = data as Partial<ErrorResponse> | undefined;
    const first = envelope?.errors?.[0];
    throw new ApiError(response.status, first?.code, first?.message ?? response.statusText, envelope?.traceId);
  }
  return data as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
