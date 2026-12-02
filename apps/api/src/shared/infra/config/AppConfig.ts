import { z } from 'zod';

/** "<limit>/<window seconds>", e.g. "10/60" = 10 requests per minute. */
const RateLimitSchema = z
  .string()
  .regex(/^\d+\/\d+$/, 'must be <limit>/<window seconds>, e.g. 10/60')
  .transform((value) => {
    const [limit, windowSeconds] = value.split('/').map(Number) as [number, number];
    return { limit, windowSeconds };
  });

/** Fastify trustProxy: "false", "true", or addresses/CIDRs/presets ("loopback", "uniquelocal"). */
const TrustProxySchema = z.string().transform((value): boolean | string => {
  if (value === 'true') return true;
  if (value === 'false' || value === '') return false;
  return value;
});

const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3333),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  DATABASE_URL: z.url(),
  KEYCLOAK_URL: z.url(),
  KEYCLOAK_ISSUER: z.url(),
  KEYCLOAK_REALM: z.string().min(1),
  KEYCLOAK_AUDIENCE: z.string().min(1),
  KEYCLOAK_CLIENT_ID: z.string().min(1),
  KEYCLOAK_CLIENT_SECRET: z.string().min(1),
  KEYCLOAK_ADMIN_CLIENT_ID: z.string().min(1),
  KEYCLOAK_ADMIN_CLIENT_SECRET: z.string().min(1),
  HTTP_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  REDIS_URL: z.url().optional(),
  TRUST_PROXY: TrustProxySchema.default(false),
  RATE_LIMIT_SIGNIN: RateLimitSchema.default({ limit: 10, windowSeconds: 60 }),
  RATE_LIMIT_SIGNUP: RateLimitSchema.default({ limit: 5, windowSeconds: 600 }),
  RATE_LIMIT_REFRESH: RateLimitSchema.default({ limit: 30, windowSeconds: 60 }),
  RATE_LIMIT_USER_SEARCH: RateLimitSchema.default({ limit: 30, windowSeconds: 60 }),
  LEDGER_URL: z.url(),
  LEDGER_NAME: z.string().regex(/^[\w-]{1,63}$/, 'letters, digits, _ and - only'),
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(1000),
  METRICS_PORT: z.coerce.number().int().min(0).max(65535).optional(),
});

export type RateLimitPolicyName = 'signin' | 'signup' | 'refresh' | 'userSearch';
export type RateLimitPolicy = { limit: number; windowSeconds: number };

export type LedgerConfig = {
  url: string;
  name: string;
};

export type KeycloakConfig = {
  /** Back-channel base URL used for HTTP calls. */
  url: string;
  /** Expected `iss` claim. Can differ from `url` (KC_HOSTNAME). */
  issuer: string;
  realm: string;
  audience: string;
  clientId: string;
  clientSecret: string;
  adminClientId: string;
  adminClientSecret: string;
};

/** Environment validated at boot: the process fails fast with every invalid variable listed. */
export class AppConfig {
  readonly port: number;
  readonly logLevel: 'debug' | 'info' | 'warn' | 'error';
  readonly databaseUrl: string;
  readonly httpTimeoutMs: number;
  readonly keycloak: KeycloakConfig;
  /** Which proxies may set X-Forwarded-For. Only the BFF (or the edge proxy) should be trusted. */
  readonly trustProxy: boolean | string;
  /** Shared store for rate limit counters. Without it, counters live in this process only. */
  readonly redisUrl: string | undefined;
  readonly rateLimits: Record<RateLimitPolicyName, RateLimitPolicy>;
  readonly ledger: LedgerConfig;
  readonly outboxPollIntervalMs: number;
  /** Port of the Prometheus endpoint. Undefined turns it off; 0 picks a free port. */
  readonly metricsPort: number | undefined;

  private constructor(env: z.infer<typeof EnvSchema>) {
    this.port = env.PORT;
    this.logLevel = env.LOG_LEVEL;
    this.databaseUrl = env.DATABASE_URL;
    this.httpTimeoutMs = env.HTTP_TIMEOUT_MS;
    this.trustProxy = env.TRUST_PROXY;
    this.redisUrl = env.REDIS_URL;
    this.rateLimits = {
      signin: env.RATE_LIMIT_SIGNIN,
      signup: env.RATE_LIMIT_SIGNUP,
      refresh: env.RATE_LIMIT_REFRESH,
      userSearch: env.RATE_LIMIT_USER_SEARCH,
    };
    this.ledger = { url: env.LEDGER_URL.replace(/\/+$/, ''), name: env.LEDGER_NAME };
    this.outboxPollIntervalMs = env.OUTBOX_POLL_INTERVAL_MS;
    this.metricsPort = env.METRICS_PORT;
    this.keycloak = {
      url: env.KEYCLOAK_URL.replace(/\/+$/, ''),
      issuer: env.KEYCLOAK_ISSUER.replace(/\/+$/, ''),
      realm: env.KEYCLOAK_REALM,
      audience: env.KEYCLOAK_AUDIENCE,
      clientId: env.KEYCLOAK_CLIENT_ID,
      clientSecret: env.KEYCLOAK_CLIENT_SECRET,
      adminClientId: env.KEYCLOAK_ADMIN_CLIENT_ID,
      adminClientSecret: env.KEYCLOAK_ADMIN_CLIENT_SECRET,
    };
  }

  static fromEnv(env: Record<string, string | undefined>): AppConfig {
    const result = EnvSchema.safeParse(env);
    if (!result.success) {
      const details = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
      throw new Error(`Invalid environment:\n${details}`);
    }
    return new AppConfig(result.data);
  }
}
