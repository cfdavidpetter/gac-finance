import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TooManyRequestsException } from '@gac/core';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/AppConfig.js';
import { RateLimit, RateLimitGuard } from './RateLimitGuard.js';
import { InMemoryRateLimitStore, RateLimitStore } from './RateLimitStore.js';

class Routes {
  @RateLimit('signin')
  signIn() {}

  @RateLimit('userSearch', { per: 'user' })
  search() {}

  open() {}
}

const config = {
  rateLimits: { signin: { limit: 2, windowSeconds: 60 }, signup: { limit: 1, windowSeconds: 600 }, refresh: { limit: 5, windowSeconds: 60 }, userSearch: { limit: 1, windowSeconds: 60 } },
} as AppConfig;

function context(handler: () => void, ip: string, userId?: string) {
  const reply = { header: vi.fn() };
  const user = userId ? { id: userId } : undefined;
  const ctx = {
    getHandler: () => handler,
    switchToHttp: () => ({ getRequest: () => ({ ip, user }), getResponse: () => reply }),
  } as unknown as ExecutionContext;
  return { ctx, reply };
}

describe('RateLimitGuard', () => {
  const guard = () => new RateLimitGuard(new Reflector(), new InMemoryRateLimitStore(), config);

  it('ignores routes without a policy', async () => {
    const g = guard();
    for (let i = 0; i < 10; i++) expect(await g.canActivate(context(Routes.prototype.open, '1.1.1.1').ctx)).toBe(true);
  });

  it('allows up to the limit per IP, then answers 429 TOO_MANY_REQUESTS with Retry-After', async () => {
    const g = guard();
    expect(await g.canActivate(context(Routes.prototype.signIn, '1.1.1.1').ctx)).toBe(true);
    expect(await g.canActivate(context(Routes.prototype.signIn, '1.1.1.1').ctx)).toBe(true);

    const { ctx, reply } = context(Routes.prototype.signIn, '1.1.1.1');
    const error = await g.canActivate(ctx).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TooManyRequestsException);
    expect(error).toMatchObject({ statusCode: 429, errors: [{ code: 'TOO_MANY_REQUESTS' }] });
    expect(reply.header).toHaveBeenCalledWith('retry-after', expect.stringMatching(/^\d+$/));
  });

  it('counts each IP separately', async () => {
    const g = guard();
    await g.canActivate(context(Routes.prototype.signIn, '1.1.1.1').ctx);
    await g.canActivate(context(Routes.prototype.signIn, '1.1.1.1').ctx);
    expect(await g.canActivate(context(Routes.prototype.signIn, '2.2.2.2').ctx)).toBe(true);
  });

  it('a per-user policy counts each signed-in user separately, even behind the same IP', async () => {
    const g = guard();
    expect(await g.canActivate(context(Routes.prototype.search, '1.1.1.1', 'user-a').ctx)).toBe(true);
    expect(await g.canActivate(context(Routes.prototype.search, '1.1.1.1', 'user-b').ctx)).toBe(true);
    await expect(g.canActivate(context(Routes.prototype.search, '2.2.2.2', 'user-a').ctx)).rejects.toBeInstanceOf(TooManyRequestsException);
  });

  it('lets the request through when the store is unavailable', async () => {
    const failing = new (class extends RateLimitStore {
      hit = vi.fn().mockRejectedValue(new Error('connection refused'));
    })();
    const g = new RateLimitGuard(new Reflector(), failing, config);
    await expect(g.canActivate(context(Routes.prototype.signIn, '1.1.1.1').ctx)).resolves.toBe(true);
  });
});
