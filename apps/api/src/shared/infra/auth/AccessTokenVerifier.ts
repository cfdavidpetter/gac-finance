import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import type { KeycloakConfig } from '../config/AppConfig.js';

export type AccessTokenClaims = {
  sub: string;
  email?: string;
  roles: string[];
};

export class InvalidAccessTokenError extends Error {
  constructor(cause: unknown) {
    super('invalid access token', { cause });
    this.name = 'InvalidAccessTokenError';
  }
}

/** Validates Keycloak access tokens locally (signature via JWKS, issuer, audience, expiry). */
export class AccessTokenVerifier {
  constructor(
    private readonly keys: JWTVerifyGetKey,
    private readonly issuer: string,
    private readonly audience: string,
  ) {}

  static forKeycloak(config: KeycloakConfig): AccessTokenVerifier {
    // JWKS is fetched through the back-channel URL; the issuer check uses the public issuer.
    const jwks = createRemoteJWKSet(new URL(`${config.url}/realms/${config.realm}/protocol/openid-connect/certs`));
    return new AccessTokenVerifier(jwks, config.issuer, config.audience);
  }

  async verify(token: string): Promise<AccessTokenClaims> {
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, this.keys, { issuer: this.issuer, audience: this.audience }));
    } catch (error) {
      throw new InvalidAccessTokenError(error);
    }
    if (!payload.sub) throw new InvalidAccessTokenError(new Error('missing sub claim'));

    const realmAccess = payload.realm_access as { roles?: unknown } | undefined;
    return {
      sub: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      roles: Array.isArray(realmAccess?.roles) ? realmAccess.roles.filter((r) => typeof r === 'string') : [],
    };
  }
}
