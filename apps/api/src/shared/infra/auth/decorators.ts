import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { AuthUser } from './AuthUser.js';

export const IS_PUBLIC = 'gac:isPublic';

/** Skips JwtAuthGuard for a route or controller. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const REQUIRED_ROLE = 'gac:requiredRole';

/** Realm roles from Keycloak that routes can require. */
export const Roles = {
  /** Reverses any operation, even when it leaves a wallet negative. */
  WALLET_OPERATOR: 'wallet-operator',
} as const;
export type Role = (typeof Roles)[keyof typeof Roles];

/** The caller's token must carry this realm role; otherwise 403. Checked by JwtAuthGuard. */
export const RequireRole = (role: Role) => SetMetadata(REQUIRED_ROLE, role);

/** Injects the authenticated caller. Only valid on routes protected by JwtAuthGuard. */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const request = ctx.switchToHttp().getRequest<{ user?: AuthUser }>();
  if (!request.user) throw new Error('CurrentUser used on a route without authentication');
  return request.user;
});
