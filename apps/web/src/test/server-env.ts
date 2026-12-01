import { NextResponse } from 'next/server';
import { resetServerConfig } from '@/lib/server/config';
import { writeSession } from '@/lib/server/session';

export const TEST_API_URL = 'http://api.test';

/** Server environment for BFF tests. */
export function useTestServerEnv(): void {
  process.env.API_URL = TEST_API_URL;
  process.env.SESSION_PASSWORD = 'test-session-password-with-32-chars-min';
  resetServerConfig();
}

export const tokens = {
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  tokenType: 'Bearer' as const,
  expiresIn: 300,
  refreshExpiresIn: 1800,
};

export const user = {
  id: '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f',
  email: 'ana@gac.dev',
  firstName: 'Ana',
  lastName: 'Souza',
  createdAt: '2026-12-01T12:00:00.000Z',
};

/** Cookie header of a real session, as the browser would send it back. */
export async function sessionCookies(): Promise<string> {
  const response = NextResponse.json({});
  await writeSession(response, tokens);
  return response.cookies
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
}
