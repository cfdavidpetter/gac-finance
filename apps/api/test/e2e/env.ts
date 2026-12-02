/** Keycloak and ledger of the local docker-compose stack. Any of them can be overridden by the environment. */
const defaults = {
  KEYCLOAK_URL: 'http://localhost:8080',
  KEYCLOAK_ISSUER: 'http://localhost:8080/realms/gac-finance',
  KEYCLOAK_REALM: 'gac-finance',
  KEYCLOAK_AUDIENCE: 'gac-finance-api',
  KEYCLOAK_CLIENT_ID: 'gac-finance-api',
  KEYCLOAK_CLIENT_SECRET: 'dev-api-secret-change-me',
  KEYCLOAK_ADMIN_CLIENT_ID: 'gac-finance-admin',
  KEYCLOAK_ADMIN_CLIENT_SECRET: 'dev-admin-secret-change-me',
  /** Keycloak's bootstrap admin, only to grant roles to test users: the app's admin client cannot. */
  KEYCLOAK_ADMIN_USER: 'admin',
  KEYCLOAK_ADMIN_PASSWORD: 'admin',
  LEDGER_URL: 'http://localhost:3068',
};

export const e2eEnv = Object.fromEntries(
  Object.entries(defaults).map(([key, value]) => [key, process.env[key] ?? value]),
) as typeof defaults;
