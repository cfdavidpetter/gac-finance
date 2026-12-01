import { vi } from 'vitest';

type Reply = { status: number; body?: unknown } | Error;

/**
 * Replaces global fetch with a queue of replies and records each call.
 * Used to play the API (server-side tests) or the BFF (component tests).
 */
export function fakeFetch() {
  const calls: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
  const replies: Reply[] = [];

  const fn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({
      url,
      method: init?.method ?? 'GET',
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    const next = replies.shift();
    if (!next) throw new Error(`unexpected fetch ${init?.method ?? 'GET'} ${url}`);
    if (next instanceof Error) throw next;
    return new Response(next.body === undefined ? null : JSON.stringify(next.body), {
      status: next.status,
      headers: { 'content-type': 'application/json' },
    });
  });

  vi.stubGlobal('fetch', fn);

  return {
    calls,
    reply(...next: Reply[]) {
      replies.push(...next);
      return this;
    },
  };
}

export function envelope(status: number, code: string, message = code) {
  return { statusCode: status, traceId: 'trace-1', errors: [{ code, message }] };
}
