import { type CanActivate, type ExecutionContext, Injectable, Logger, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TooManyRequestsException } from '@gac/core';
import { ErrorCodes } from '@gac/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthUser } from '../auth/AuthUser.js';
import { AppConfig, type RateLimitPolicyName } from '../config/AppConfig.js';
import { RateLimitStore } from './RateLimitStore.js';

const RATE_LIMIT_POLICY = 'gac:rateLimitPolicy';

type RateLimitRule = { policy: RateLimitPolicyName; per: 'ip' | 'user' };

/**
 * Limits requests on the route with the policy configured in AppConfig.rateLimits, counted per client IP
 * (public routes) or per signed-in user.
 */
export const RateLimit = (policy: RateLimitPolicyName, { per = 'ip' }: { per?: 'ip' | 'user' } = {}) =>
  SetMetadata(RATE_LIMIT_POLICY, { policy, per } satisfies RateLimitRule);

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly store: RateLimitStore,
    private readonly config: AppConfig,
  ) {}

  private readonly logger = new Logger('RateLimitGuard');

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.get<RateLimitRule | undefined>(RATE_LIMIT_POLICY, ctx.getHandler());
    if (!rule) return true;

    const { limit, windowSeconds } = this.config.rateLimits[rule.policy];
    const http = ctx.switchToHttp();
    const request = http.getRequest<FastifyRequest & { user?: AuthUser }>();
    // request.ip honors X-Forwarded-For only from proxies listed in TRUST_PROXY.
    const client = rule.per === 'user' && request.user ? `user:${request.user.id}` : request.ip;

    let hit;
    try {
      hit = await this.store.hit(`${rule.policy}:${client}`, windowSeconds * 1000);
    } catch (error) {
      // Fail open: an unavailable counter must not take sign in down. Keycloak still limits per account.
      this.logger.warn(`rate limit skipped, store unavailable: ${String(error)}`);
      return true;
    }

    const { count, resetAt } = hit;
    if (count <= limit) return true;

    const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));
    void http.getResponse<FastifyReply>().header('retry-after', String(retryAfterSeconds));
    throw new TooManyRequestsException(
      [{ code: ErrorCodes.TOO_MANY_REQUESTS, message: 'Too many attempts, try again later' }],
      retryAfterSeconds,
    );
  }
}
