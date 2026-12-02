import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { ForbiddenException, UnauthorizedException } from '@gac/core';
import { describe, expect, it, vi } from 'vitest';
import { type AccessTokenVerifier, InvalidAccessTokenError } from './AccessTokenVerifier.js';
import type { AuthUser, AuthUserResolver } from './AuthUser.js';
import { IS_PUBLIC, REQUIRED_ROLE, Roles } from './decorators.js';
import { JwtAuthGuard } from './JwtAuthGuard.js';

function setup({ isPublic = false, userId = 'user-1' as string | null, role = undefined as string | undefined } = {}) {
  const metadata: Record<string, unknown> = { [IS_PUBLIC]: isPublic, [REQUIRED_ROLE]: role };
  const reflector = { getAllAndOverride: vi.fn((key: string) => metadata[key]) } as unknown as Reflector;
  const verifier = {
    verify: vi.fn(async (token: string) => {
      if (token !== 'good') throw new InvalidAccessTokenError(new Error('bad'));
      return { sub: 'kc-sub', email: 'ana@gac.dev', roles: ['r'] };
    }),
  } as unknown as AccessTokenVerifier;
  const users: AuthUserResolver = { userIdBySubject: vi.fn(async () => userId) };
  const guard = new JwtAuthGuard(reflector, verifier, users);

  const request: { headers: Record<string, string>; user?: AuthUser } = { headers: {} };
  const ctx = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { guard, ctx, request, verifier, users };
}

async function errorCode(promise: Promise<unknown>) {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(UnauthorizedException);
  return (error as UnauthorizedException).errors[0]?.code;
}

describe('JwtAuthGuard', () => {
  describe('@RequireRole', () => {
    it('lets the caller through when the token carries the role', async () => {
      const { guard, ctx, request } = setup({ role: 'r' });
      request.headers.authorization = 'Bearer good';
      await expect(guard.canActivate(ctx)).resolves.toBe(true);
    });

    it('answers 403 FORBIDDEN when it does not, after authenticating', async () => {
      const { guard, ctx, request } = setup({ role: Roles.WALLET_OPERATOR });
      request.headers.authorization = 'Bearer good';
      const error = await guard.canActivate(ctx).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).errors[0]?.code).toBe('FORBIDDEN');
    });

    it('a missing token is still 401, not 403', async () => {
      const { guard, ctx } = setup({ role: Roles.WALLET_OPERATOR });
      expect(await errorCode(guard.canActivate(ctx))).toBe('MISSING_TOKEN');
    });
  });

  it('lets public routes through without a token', async () => {
    const { guard, ctx, verifier } = setup({ isPublic: true });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(verifier.verify).not.toHaveBeenCalled();
  });

  it('rejects a request without a bearer token with MISSING_TOKEN', async () => {
    const { guard, ctx, request } = setup();
    expect(await errorCode(guard.canActivate(ctx))).toBe('MISSING_TOKEN');
    request.headers.authorization = 'Basic abc';
    expect(await errorCode(guard.canActivate(ctx))).toBe('MISSING_TOKEN');
  });

  it('rejects an invalid token with INVALID_TOKEN', async () => {
    const { guard, ctx, request } = setup();
    request.headers.authorization = 'Bearer bad';
    expect(await errorCode(guard.canActivate(ctx))).toBe('INVALID_TOKEN');
  });

  it('rejects a valid token whose subject has no local user with USER_NOT_PROVISIONED', async () => {
    const { guard, ctx, request } = setup({ userId: null });
    request.headers.authorization = 'Bearer good';
    expect(await errorCode(guard.canActivate(ctx))).toBe('USER_NOT_PROVISIONED');
  });

  it('attaches the local user to the request', async () => {
    const { guard, ctx, request, users } = setup();
    request.headers.authorization = 'Bearer good';
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(users.userIdBySubject).toHaveBeenCalledWith('kc-sub');
    expect(request.user).toEqual({ id: 'user-1', subject: 'kc-sub', email: 'ana@gac.dev', roles: ['r'] });
  });
});
