import { e2eEnv } from './env.js';

/** Token of Keycloak's bootstrap admin (master realm). */
export async function bootstrapAdminToken(): Promise<string> {
  const res = await fetch(`${e2eEnv.KEYCLOAK_URL}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'password',
      client_id: 'admin-cli',
      username: e2eEnv.KEYCLOAK_ADMIN_USER,
      password: e2eEnv.KEYCLOAK_ADMIN_PASSWORD,
    }),
  });
  if (!res.ok) throw new Error(`Keycloak bootstrap admin login failed: HTTP ${res.status}`);
  return ((await res.json()) as { access_token: string }).access_token;
}
