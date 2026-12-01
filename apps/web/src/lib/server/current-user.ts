import 'server-only';
import { ErrorCodes, type ErrorResponse, type UserResponse } from '@gac/contracts';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from '../session-cookies';
import { callApi } from './api-client';

/**
 * Data Access Layer: the signed-in user, read at request time (call it inside a <Suspense> boundary).
 * - valid access token: returns the user;
 * - expired or missing access token but a refresh cookie: goes through /api/auth/refresh and comes back;
 * - no session: goes to the sign in page.
 */
export async function getCurrentUser(returnTo: string): Promise<UserResponse> {
  const store = await cookies();
  const accessToken = store.get(ACCESS_TOKEN_COOKIE)?.value;
  const hasRefreshToken = !!store.get(REFRESH_TOKEN_COOKIE)?.value;
  const next = encodeURIComponent(returnTo);

  if (accessToken) {
    const me = await callApi<UserResponse>('/me', { accessToken });
    if (me.status === 200) return me.body as UserResponse;

    const code = (me.body as ErrorResponse | undefined)?.errors?.[0]?.code;
    // A refresh would not help: the account exists in Keycloak but not in the API.
    if (code === ErrorCodes.USER_NOT_PROVISIONED) redirect(`/signin?next=${next}&reason=${code}`);
    if (me.status !== 401) throw new Error(`could not load the signed-in user (HTTP ${me.status})`);
  }

  if (hasRefreshToken) redirect(`/api/auth/refresh?next=${next}`);
  redirect(`/signin?next=${next}`);
}
