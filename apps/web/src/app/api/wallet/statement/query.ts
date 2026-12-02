import type { NextRequest } from 'next/server';

/** `?from=...&to=...` with only the allowed names, or nothing. */
export function forwardedQuery(request: NextRequest, names: string[]): string {
  const query = new URLSearchParams();
  for (const name of names) {
    const value = request.nextUrl.searchParams.get(name);
    if (value) query.set(name, value);
  }
  const text = query.toString();
  return text ? `?${text}` : '';
}
