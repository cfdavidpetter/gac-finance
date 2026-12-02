import { NextResponse, type NextRequest } from 'next/server';
import { REFRESH_TOKEN_COOKIE } from './lib/session-cookies';

/**
 * Optimistic gate for private pages: without a session cookie, go straight to the sign in page.
 * The real check happens on the server (getCurrentUser) and in the API.
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has(REFRESH_TOKEN_COOKIE)) return NextResponse.next();

  const signIn = new URL('/signin', request.url);
  signIn.searchParams.set('next', `${request.nextUrl.pathname}${request.nextUrl.search}`);
  return NextResponse.redirect(signIn);
}

export const config = {
  matcher: ['/home/:path*', '/statement/:path*'],
};
