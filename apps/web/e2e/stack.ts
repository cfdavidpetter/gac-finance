import { randomUUID } from 'node:crypto';

/** Ports of the stack started by global-setup. They differ from the dev ports, so `pnpm dev` can keep running. */
export const API_PORT = 3334;
export const WEB_PORT = 3100;
export const API_URL = `http://localhost:${API_PORT}`;
export const WEB_URL = `http://localhost:${WEB_PORT}`;

/** Keycloak of the root docker-compose stack. Overridable through the environment. */
export const keycloak = {
  url: process.env.KEYCLOAK_URL ?? 'http://localhost:8080',
  realm: process.env.KEYCLOAK_REALM ?? 'gac-finance',
  adminClientId: process.env.KEYCLOAK_ADMIN_CLIENT_ID ?? 'gac-finance-admin',
  adminClientSecret: process.env.KEYCLOAK_ADMIN_CLIENT_SECRET ?? 'dev-admin-secret-change-me',
};

/** Formance Ledger of the root docker-compose stack. Each run gets its own ledger in it. */
export const ledgerUrl = process.env.LEDGER_URL ?? 'http://localhost:3068';

/** Every user created by these tests uses this prefix, so teardown can find and delete them. */
export const E2E_EMAIL_PREFIX = 'e2e-web-';

export function uniqueEmail(): string {
  return `${E2E_EMAIL_PREFIX}${randomUUID()}@gac.dev`;
}
