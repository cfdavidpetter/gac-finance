import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ForbiddenException, UnauthorizedException } from '@gac/core';
import { ErrorCodes } from '@gac/contracts';
import { trace } from '@opentelemetry/api';
import { requestContext } from '../observability/RequestContext.js';
import { AccessTokenVerifier, InvalidAccessTokenError } from './AccessTokenVerifier.js';
import { AUTH_USER_RESOLVER, type AuthUser, type AuthUserResolver } from './AuthUser.js';
import { IS_PUBLIC, REQUIRED_ROLE, type Role } from './decorators.js';

type RequestWithUser = { headers: Record<string, string | string[] | undefined>; user?: AuthUser };

/** Global guard: every route requires a valid Bearer token unless marked with @Public(), and the role of @RequireRole(). */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly verifier: AccessTokenVerifier,
    @Inject(AUTH_USER_RESOLVER) private readonly users: AuthUserResolver,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    if (isPublic) return true;

    const request = ctx.switchToHttp().getRequest<RequestWithUser>();
    const token = bearerToken(request.headers.authorization);
    if (!token) {
      throw new UnauthorizedException([{ code: ErrorCodes.MISSING_TOKEN, message: 'Missing bearer token' }]);
    }

    let claims;
    try {
      claims = await this.verifier.verify(token);
    } catch (error) {
      if (error instanceof InvalidAccessTokenError) {
        throw new UnauthorizedException([{ code: ErrorCodes.INVALID_TOKEN, message: 'Invalid or expired token' }]);
      }
      throw error;
    }

    const userId = await this.users.userIdBySubject(claims.sub);
    if (!userId) {
      throw new UnauthorizedException([{ code: ErrorCodes.USER_NOT_PROVISIONED, message: 'User is not registered in the API' }]);
    }

    request.user = { id: userId, subject: claims.sub, email: claims.email, roles: claims.roles };
    requestContext.setUser(userId);
    trace.getActiveSpan()?.setAttribute('enduser.id', userId);

    const role = this.reflector.getAllAndOverride<Role | undefined>(REQUIRED_ROLE, [ctx.getHandler(), ctx.getClass()]);
    if (role && !claims.roles.includes(role)) {
      throw new ForbiddenException([{ code: ErrorCodes.FORBIDDEN, message: `Requires the ${role} role` }]);
    }
    return true;
  }
}

function bearerToken(header: string | string[] | undefined): string | null {
  if (typeof header !== 'string') return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}
