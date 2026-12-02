import { execFileSync } from 'node:child_process';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer } from '@testcontainers/redis';
import { e2eEnv } from './env.js';
import { bootstrapAdminToken } from './keycloak-admin.js';

/**
 * E2E runs the real app against:
 * - an isolated Postgres and Redis (Testcontainers), with the Prisma migrations applied;
 * - the real Keycloak from the root docker-compose (`make up`), so tokens, password policy and
 *   Admin API behavior are the real ones;
 * - the real Formance Ledger from the same stack, in a ledger created for this run only.
 */
export default async function setup(): Promise<() => Promise<void>> {
  await assertKeycloakIsUp();
  await assertRealmRoles();
  const ledgerName = await createLedger();

  const [postgres, redis] = await Promise.all([
    new PostgreSqlContainer('postgres:17-alpine')
      .withDatabase('gac_finance_e2e')
      .withUsername('gac_finance')
      .withPassword('gac_finance')
      .start(),
    new RedisContainer('redis:8-alpine').start(),
  ]);

  const databaseUrl = postgres.getConnectionUri();
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: databaseUrl, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });

  // Test workers inherit this environment; AppConfig reads it at boot.
  Object.assign(process.env, e2eEnv, {
    DATABASE_URL: databaseUrl,
    REDIS_URL: redis.getConnectionUrl(),
    LEDGER_NAME: ledgerName,
    OUTBOX_POLL_INTERVAL_MS: '100',
    LOG_LEVEL: 'error',
  });

  return async () => {
    await Promise.all([postgres.stop(), redis.stop()]);
  };
}

async function assertKeycloakIsUp(): Promise<void> {
  const url = `${e2eEnv.KEYCLOAK_URL}/realms/${e2eEnv.KEYCLOAK_REALM}/.well-known/openid-configuration`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (res.ok) return;
    throw new Error(`HTTP ${res.status}`);
  } catch (error) {
    throw new Error(`Keycloak is not reachable at ${url} (${String(error)}). Run \`make up\` at the repo root first.`, {
      cause: error,
    });
  }
}

/** The realm file is imported once: a Keycloak from before the role was added needs `make keycloak-init`. */
async function assertRealmRoles(): Promise<void> {
  const url = `${e2eEnv.KEYCLOAK_URL}/admin/realms/${e2eEnv.KEYCLOAK_REALM}/roles/wallet-operator`;
  const res = await fetch(url, { headers: { authorization: `Bearer ${await bootstrapAdminToken()}` } });
  if (!res.ok) throw new Error(`Realm role wallet-operator is missing (HTTP ${res.status}). Run \`make keycloak-init\` at the repo root.`);
}

/** A new ledger per run: balances never leak between runs, and the dev ledger is never touched. */
async function createLedger(): Promise<string> {
  const name = `e2e-${Date.now()}`;
  const url = `${e2eEnv.LEDGER_URL}/v2/${name}`;
  try {
    const res = await fetch(url, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(3000) });
    if (res.ok) return name;
    throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  } catch (error) {
    throw new Error(`Could not create a ledger at ${url} (${String(error)}). Run \`make up\` at the repo root first.`, { cause: error });
  }
}
