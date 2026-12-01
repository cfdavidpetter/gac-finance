import { execFileSync } from 'node:child_process';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer } from '@testcontainers/redis';
import { e2eEnv } from './env.js';

/**
 * E2E runs the real app against:
 * - an isolated Postgres and Redis (Testcontainers), with the Prisma migrations applied;
 * - the real Keycloak from the root docker-compose (`make up`), so tokens, password policy and
 *   Admin API behavior are the real ones.
 */
export default async function setup(): Promise<() => Promise<void>> {
  await assertKeycloakIsUp();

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
  Object.assign(process.env, e2eEnv, { DATABASE_URL: databaseUrl, REDIS_URL: redis.getConnectionUrl(), LOG_LEVEL: 'error' });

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
