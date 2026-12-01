export const DEFAULT_AFTER_LOGIN = '/home';

/**
 * Accepts only same-origin paths for post-login redirects ("/home?tab=1"), blocking open redirects
 * such as "//evil.com", "https://evil.com" or "/\evil.com".
 */
export function safeNextPath(next: string | null | undefined, fallback = DEFAULT_AFTER_LOGIN): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback;
  if (next.startsWith('/api/')) return fallback;
  return next;
}
