import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Kysely } from 'kysely';
import { expect } from 'vitest';
import { createApp } from '../../src/bootstrap.js';
import type { ObservabilityOptions } from '../../src/shared/infra/observability/observability.module.js';
import { KYSELY } from '../../src/shared/infra/database/tokens.js';
import type { DB } from '../../src/shared/infra/database/types.js';
import { e2eEnv } from './env.js';
import { bootstrapAdminToken } from './keycloak-admin.js';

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

export async function startApp(options: ObservabilityOptions = {}): Promise<TestApp> {
  const app = await createApp(options);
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

/** Gives a realm role to a user. The role shows up in the tokens issued after this. */
export async function grantRealmRole(email: string, roleName: string): Promise<void> {
  const token = await bootstrapAdminToken();
  const realm = `${e2eEnv.KEYCLOAK_URL}/admin/realms/${e2eEnv.KEYCLOAK_REALM}`;
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const role = await (await fetch(`${realm}/roles/${roleName}`, { headers })).json();
  const [user] = (await (await fetch(`${realm}/users?email=${encodeURIComponent(email)}&exact=true`, { headers })).json()) as { id: string }[];
  if (!user) throw new Error(`no Keycloak user ${email}`);
  const res = await fetch(`${realm}/users/${user.id}/role-mappings/realm`, { method: 'POST', headers, body: JSON.stringify([role]) });
  if (res.status !== 204) throw new Error(`could not grant ${roleName} to ${email}: HTTP ${res.status}`);
}

export const E2E_PASSWORD = 'Secret123';

export function expectError(res: { status: number; body: any }, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.body).toMatchObject({ statusCode: status, errors: expect.arrayContaining([expect.objectContaining({ code })]) });
}

/** Users with wallets, for the wallet specs. `app` is read lazily because the app starts in beforeAll. */
export function walletActions(app: () => TestApp, keycloak: KeycloakCleaner) {
  /** Signs up and in. */
  async function newUser(name: { firstName: string; lastName: string } = { firstName: 'Ana', lastName: 'Souza' }, email = uniqueEmail()) {
    keycloak.track(email);
    const signUp = await app().request({ method: 'POST', url: '/auth/signup', body: { email, password: E2E_PASSWORD, ...name } });
    expect(signUp.status).toBe(201);
    const signIn = await app().request({ method: 'POST', url: '/auth/signin', body: { email, password: E2E_PASSWORD } });
    expect(signIn.status).toBe(200);
    return { userId: signUp.body.id as string, token: signIn.body.accessToken as string, email };
  }

  /** The wallet is provisioned by the outbox relay, shortly after sign up. */
  async function activeWallet(token: string, timeoutMs = 10_000) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const res = await app().request({ method: 'GET', url: '/wallet', token });
      if (res.status === 200 && res.body.status === 'ACTIVE') return res.body;
      if (Date.now() > deadline) throw new Error(`wallet not active after ${timeoutMs}ms: ${res.status} ${JSON.stringify(res.body)}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  /** A user whose wallet is ready to use. */
  async function readyUser(name?: { firstName: string; lastName: string }, email?: string) {
    const user = await newUser(name, email);
    const wallet = await activeWallet(user.token);
    return { ...user, walletId: wallet.id as string };
  }

  /** `null` sends no Idempotency-Key. */
  function deposit(token: string, amountCents: unknown, idempotencyKey: string | null = randomUUID()) {
    return app().request({
      method: 'POST',
      url: '/wallet/deposits',
      token,
      body: { amountCents },
      headers: idempotencyKey ? { 'idempotency-key': idempotencyKey } : {},
    });
  }

  async function balanceOf(token: string): Promise<string> {
    const res = await app().request({ method: 'GET', url: '/wallet', token });
    expect(res.status).toBe(200);
    return res.body.balanceCents;
  }

  /** Signs in again, e.g. to get a token with a role granted after sign up. */
  async function signIn(email: string): Promise<string> {
    const res = await app().request({ method: 'POST', url: '/auth/signin', body: { email, password: E2E_PASSWORD } });
    expect(res.status).toBe(200);
    return res.body.accessToken as string;
  }

  return { newUser, activeWallet, readyUser, deposit, balanceOf, signIn };
}
