import { type CanActivate, type ExecutionContext, Injectable, Logger, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TooManyRequestsException } from '@gac/core';
import { ErrorCodes } from '@gac/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppConfig, type RateLimitPolicyName } from '../config/AppConfig.js';
import { RateLimitStore } from './RateLimitStore.js';

const RATE_LIMIT_POLICY = 'gac:rateLimitPolicy';

/** Limits requests per client IP on the route, with the policy configured in AppConfig.rateLimits. */
export const RateLimit = (policy: RateLimitPolicyName) => SetMetadata(RATE_LIMIT_POLICY, policy);

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly store: RateLimitStore,
    private readonly config: AppConfig,
  ) {}

  private readonly logger = new Logger('RateLimitGuard');

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const policyName = this.reflector.get<RateLimitPolicyName | undefined>(RATE_LIMIT_POLICY, ctx.getHandler());
    if (!policyName) return true;

    const { limit, windowSeconds } = this.config.rateLimits[policyName];
    const http = ctx.switchToHttp();
    // request.ip honors X-Forwarded-For only from proxies listed in TRUST_PROXY.
    const ip = http.getRequest<FastifyRequest>().ip;

    let hit;
    try {
      hit = await this.store.hit(`${policyName}:${ip}`, windowSeconds * 1000);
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
