import 'server-only';
import { z } from 'zod';

const ServerEnvSchema = z.object({
  API_URL: z.url().transform((url) => url.replace(/\/+$/, '')),
  SESSION_PASSWORD: z.string().min(32, 'must have at least 32 characters'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  COOKIE_SECURE: z.enum(['true', 'false']).optional(),
});

export type ServerConfig = {
  apiUrl: string;
  sessionPassword: string;
  secureCookies: boolean;
};

let cached: ServerConfig | undefined;

/** Server-only settings, validated on first use. */
export function serverConfig(): ServerConfig {
  if (cached) return cached;
  const result = ServerEnvSchema.safeParse(process.env);
  if (!result.success) {
    const details = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid web server environment:\n${details}`);
  }
  cached = {
    apiUrl: result.data.API_URL,
    sessionPassword: result.data.SESSION_PASSWORD,
    secureCookies: result.data.COOKIE_SECURE ? result.data.COOKIE_SECURE === 'true' : result.data.NODE_ENV === 'production',
  };
  return cached;
}

/** Tests only: forget the cached config so a changed environment is read again. */
export function resetServerConfig(): void {
  cached = undefined;
}
