import { randomBytes } from 'node:crypto';

/** Same format as a W3C trace id (32 hex), so the API's tracing can adopt it as is. */
export function newTraceId(): string {
  return randomBytes(16).toString('hex');
}

/**
 * W3C traceparent carrying our trace id, so the API's spans join the trace the BFF started. A UUID works too
 * (its hex digits are a valid trace id). Returns null for ids that cannot be one, e.g. "trace-abc-123".
 */
export function traceparentFor(traceId: string): string | null {
  const hex = traceId.replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex) || /^0+$/.test(hex)) return null;
  return `00-${hex}-${randomBytes(8).toString('hex')}-01`;
}
