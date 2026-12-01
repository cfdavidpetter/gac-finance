import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Kysely } from 'kysely';
import { createApp } from '../../src/bootstrap.js';
import { KYSELY } from '../../src/shared/infra/database/tokens.js';
import type { DB } from '../../src/shared/infra/database/types.js';
import { e2eEnv } from './env.js';

export type TestApp = {
  app: NestFastifyApplication;
  db: Kysely<DB>;
  /** `ip` is the client address. Defaults to a new one per call, so rate limits do not leak between tests. */
  request(options: {
    method: 'GET' | 'POST';
    url: string;
    body?: unknown;
    token?: string;
    headers?: Record<string, string>;
    ip?: string;
  }): Promise<{
    status: number;
    body: any;
    headers: Record<string, unknown>;
  }>;
  close(): Promise<void>;
};

export async function startApp(): Promise<TestApp> {
  const app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const db = app.get<Kysely<DB>>(KYSELY);

  return {
    app,
    db,
    async request({ method, url, body, token, headers, ip = randomIp() }) {
      const res = await app.inject({
        method,
        url,
        remoteAddress: ip,
        payload: body as never,
        headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
      });
      return { status: res.statusCode, body: res.body ? safeJson(res.body) : undefined, headers: res.headers };
    },
    close: () => app.close(),
  };
}

function randomIp(): string {
  const octet = () => Math.floor(Math.random() * 254) + 1;
  return `10.${octet()}.${octet()}.${octet()}`;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Unique email per test, so runs never collide in the shared Keycloak. */
export function uniqueEmail(): string {
  return `e2e-${randomUUID()}@gac.dev`;
}

/** Removes users created by the tests from the shared Keycloak. */
export class KeycloakCleaner {
  private readonly emails = new Set<string>();

  track(email: string): string {
    this.emails.add(email.toLowerCase());
    return email;
  }

  async cleanup(): Promise<void> {
    if (!this.emails.size) return;
    const token = await adminToken();
    const base = `${e2eEnv.KEYCLOAK_URL}/admin/realms/${e2eEnv.KEYCLOAK_REALM}/users`;
    for (const email of this.emails) {
      const res = await fetch(`${base}?email=${encodeURIComponent(email)}&exact=true`, { headers: { authorization: `Bearer ${token}` } });
      const users = (await res.json()) as { id: string }[];
      for (const user of users) {
        await fetch(`${base}/${user.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
      }
    }
    this.emails.clear();
  }
}

export async function keycloakUserExists(email: string): Promise<boolean> {
  const token = await adminToken();
  const res = await fetch(
    `${e2eEnv.KEYCLOAK_URL}/admin/realms/${e2eEnv.KEYCLOAK_REALM}/users?email=${encodeURIComponent(email)}&exact=true`,
    { headers: { authorization: `Bearer ${token}` } },
  );
  return ((await res.json()) as unknown[]).length > 0;
}

async function adminToken(): Promise<string> {
  const res = await fetch(`${e2eEnv.KEYCLOAK_URL}/realms/${e2eEnv.KEYCLOAK_REALM}/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: e2eEnv.KEYCLOAK_ADMIN_CLIENT_ID,
      client_secret: e2eEnv.KEYCLOAK_ADMIN_CLIENT_SECRET,
    }),
  });
  return ((await res.json()) as { access_token: string }).access_token;
}
