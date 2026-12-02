const SENSITIVE_KEY = /pass(word)?|secret|token|authorization|cookie|idempotency/i;
const EMAIL = /^([^\s@]+)@([^\s@]+\.[^\s@]+)$/;
const MAX_DEPTH = 4;
const MAX_STRING = 200;

/** "maria@gac.dev" -> "ma•••@gac.dev": enough to tell people apart in a log, not enough to contact them. */
export function maskEmail(email: string): string {
  const match = EMAIL.exec(email);
  if (!match) return email;
  const [, local = '', domain] = match;
  return `${local.slice(0, local.length <= 3 ? 1 : 2)}•••@${domain}`;
}

/**
 * Copy of a value that is safe to log: secrets dropped (passwords, tokens, idempotency keys), emails masked,
 * long strings cut. Use case inputs go through it before reaching the logs.
 */
export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : maskEmail(value);
  if (value === null || typeof value !== 'object') return typeof value === 'bigint' ? value.toString() : value;
  if (depth >= MAX_DEPTH) return '[…]';
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));

  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (SENSITIVE_KEY.test(key) || item === undefined) continue;
    out[key] = redact(item, depth + 1);
  }
  return out;
}
