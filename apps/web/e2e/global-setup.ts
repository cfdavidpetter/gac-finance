import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { API_PORT, API_URL, E2E_EMAIL_PREFIX, keycloak, ledgerUrl, WEB_PORT, WEB_URL } from './stack';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const API_DIR = fileURLToPath(new URL('../../api/', import.meta.url));
const WEB_DIR = fileURLToPath(new URL('../', import.meta.url));

/**
 * Starts an isolated stack for the browser tests:
 * - Postgres via Testcontainers, with the API migrations applied;
 * - the built API on API_PORT;
 * - the built web app (`next start`, production mode) on WEB_PORT, pointing at that API;
 * - the real Keycloak and Formance Ledger from the root docker-compose (`make up`), with a ledger for this run.
 * The web app must be built before (`pnpm test:e2e` does it).
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  await assertKeycloakIsUp();
  await assertPortsAreFree();
  const ledgerName = await createLedger();

  const postgres = await new PostgreSqlContainer('postgres:17-alpine')
    .withDatabase('gac_finance_web_e2e')
    .withUsername('gac_finance')
    .withPassword('gac_finance')
    .start();
  const databaseUrl = postgres.getConnectionUri();

  const processes: ChildProcess[] = [];
  const teardown = async () => {
    for (const child of processes.reverse()) child.kill('SIGTERM');
    await postgres.stop();
    await deleteTestUsersFromKeycloak();
  };

  try {
    execFileSync('pnpm', ['--filter', '@gac/api', 'exec', 'prisma', 'migrate', 'deploy'], {
      cwd: ROOT,
      env: { ...process.env, DATABASE_URL: databaseUrl, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    // The API and the workspace packages it imports at runtime.
    execFileSync('pnpm', ['--filter', '@gac/api...', 'build'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });

    processes.push(
      spawn('node', ['dist/main.js'], {
        cwd: API_DIR,
        stdio: ['ignore', 'ignore', 'inherit'],
        env: {
          ...process.env,
          PORT: String(API_PORT),
          LOG_LEVEL: 'error',
          DATABASE_URL: databaseUrl,
          KEYCLOAK_URL: keycloak.url,
          KEYCLOAK_ISSUER: `${keycloak.url}/realms/${keycloak.realm}`,
          KEYCLOAK_REALM: keycloak.realm,
          KEYCLOAK_AUDIENCE: 'gac-finance-api',
          KEYCLOAK_CLIENT_ID: 'gac-finance-api',
          KEYCLOAK_CLIENT_SECRET: process.env.GAC_API_CLIENT_SECRET ?? 'dev-api-secret-change-me',
          KEYCLOAK_ADMIN_CLIENT_ID: keycloak.adminClientId,
          KEYCLOAK_ADMIN_CLIENT_SECRET: keycloak.adminClientSecret,
          TRUST_PROXY: 'loopback',
          LEDGER_URL: ledgerUrl,
          LEDGER_NAME: ledgerName,
          OUTBOX_POLL_INTERVAL_MS: '200',
          // Every browser test comes from the same address; the limits themselves are covered by the API e2e.
          RATE_LIMIT_SIGNIN: '1000/60',
          RATE_LIMIT_SIGNUP: '1000/60',
          RATE_LIMIT_REFRESH: '1000/60',
        },
      }),
    );
    await waitForUrl(`${API_URL}/health/ready`, 'API');

    processes.push(
      spawn('node', ['node_modules/next/dist/bin/next', 'start', '--port', String(WEB_PORT)], {
        cwd: WEB_DIR,
        stdio: ['ignore', 'ignore', 'inherit'],
        env: {
          ...process.env,
          NODE_ENV: 'production',
          API_URL,
          SESSION_PASSWORD: 'e2e-session-password-with-at-least-32-chars',
        },
      }),
    );
    await waitForUrl(`${WEB_URL}/signin`, 'web');
  } catch (error) {
    await teardown();
    throw error;
  }

  return teardown;
}

async function waitForUrl(url: string, name: string, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`${name} did not come up at ${url} within ${timeoutMs / 1000}s`);
}

async function assertPortsAreFree(): Promise<void> {
  for (const url of [API_URL, WEB_URL]) {
    const inUse = await fetch(url, { signal: AbortSignal.timeout(1000) }).then(
      () => true,
      () => false,
    );
    if (inUse) throw new Error(`${url} is already in use. Stop whatever is running there before the e2e tests.`);
  }
}

async function assertKeycloakIsUp(): Promise<void> {
  const url = `${keycloak.url}/realms/${keycloak.realm}/.well-known/openid-configuration`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (res.ok) return;
    throw new Error(`HTTP ${res.status}`);
  } catch (error) {
    throw new Error(`Keycloak is not reachable at ${url}. Run \`make up\` at the repo root first.`, { cause: error });
  }
}

async function createLedger(): Promise<string> {
  const name = `web-e2e-${Date.now()}`;
  const url = `${ledgerUrl}/v2/${name}`;
  const res = await fetch(url, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(3000) }).catch(
    (error: unknown) => {
      throw new Error(`Formance Ledger is not reachable at ${ledgerUrl}. Run \`make up\` at the repo root first.`, { cause: error });
    },
  );
  if (!res.ok) throw new Error(`Could not create the ledger ${name}: HTTP ${res.status} ${await res.text()}`);
  return name;
}

async function deleteTestUsersFromKeycloak(): Promise<void> {
  const tokenRes = await fetch(`${keycloak.url}/realms/${keycloak.realm}/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: keycloak.adminClientId,
      client_secret: keycloak.adminClientSecret,
    }),
  });
  const { access_token: token } = (await tokenRes.json()) as { access_token: string };
  const base = `${keycloak.url}/admin/realms/${keycloak.realm}/users`;
  const users = (await (
    await fetch(`${base}?search=${encodeURIComponent(E2E_EMAIL_PREFIX)}&max=1000`, { headers: { authorization: `Bearer ${token}` } })
  ).json()) as { id: string; email?: string }[];

  for (const user of users.filter((u) => u.email?.startsWith(E2E_EMAIL_PREFIX))) {
    await fetch(`${base}/${user.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
  }
}
