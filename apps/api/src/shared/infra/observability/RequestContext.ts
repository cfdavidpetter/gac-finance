import { AsyncLocalStorage } from 'node:async_hooks';
import { trace } from '@opentelemetry/api';

export type RequestContextStore = { traceId: string; userId?: string };

const als = new AsyncLocalStorage<RequestContextStore>();

/**
 * Who and what the current async flow belongs to: an HTTP request or an outbox delivery. Read by the logger,
 * so every line carries the trace and the user without passing them around.
 */
export const requestContext = {
  run<T>(store: RequestContextStore, fn: () => T): T {
    return als.run(store, fn);
  },

  get(): RequestContextStore | undefined {
    return als.getStore();
  },

  /** Set by the auth guard once the caller is known. */
  setUser(userId: string): void {
    const store = als.getStore();
    if (store) store.userId = userId;
  },
};

/** Trace of the current flow: the active span when tracing is on, otherwise the request's trace id. */
export function currentTrace(): { traceId?: string; spanId?: string } {
  const span = trace.getActiveSpan()?.spanContext();
  if (span && trace.isSpanContextValid(span)) return { traceId: span.traceId, spanId: span.spanId };
  const traceId = als.getStore()?.traceId;
  return traceId ? { traceId } : {};
}
