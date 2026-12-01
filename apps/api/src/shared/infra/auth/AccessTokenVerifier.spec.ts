import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { AccessTokenVerifier, InvalidAccessTokenError } from './AccessTokenVerifier.js';

const ISSUER = 'http://localhost:8080/realms/gac-finance';
const AUDIENCE = 'gac-finance-api';

type PrivateKey = Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

let privateKey: PrivateKey;
let otherKey: PrivateKey;
let verifier: AccessTokenVerifier;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  otherKey = (await generateKeyPair('RS256')).privateKey;
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256' };
  verifier = new AccessTokenVerifier(createLocalJWKSet({ keys: [jwk] }), ISSUER, AUDIENCE);
});

function token(overrides: { iss?: string; aud?: string | string[]; exp?: string; sub?: string | null; key?: PrivateKey } = {}) {
  const jwt = new SignJWT({ email: 'ana@gac.dev', realm_access: { roles: ['default-roles-gac-finance', 42] } })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(overrides.iss ?? ISSUER)
    .setAudience(overrides.aud ?? [AUDIENCE, 'account'])
    .setIssuedAt()
    .setExpirationTime(overrides.exp ?? '5m');
  if (overrides.sub !== null) jwt.setSubject(overrides.sub ?? 'kc-sub-1');
  return jwt.sign(overrides.key ?? privateKey);
}

describe('AccessTokenVerifier', () => {
  it('returns sub, email and string roles of a valid token', async () => {
    await expect(verifier.verify(await token())).resolves.toEqual({
      sub: 'kc-sub-1',
      email: 'ana@gac.dev',
      roles: ['default-roles-gac-finance'],
    });
  });

  it.each([
    ['with wrong issuer', { iss: 'http://evil/realms/gac-finance' }],
    ['with wrong audience', { aud: 'other-client' }],
    ['that is expired', { exp: '-1m' }],
    ['without sub', { sub: null }],
  ])('rejects a token %s', async (_, overrides) => {
    await expect(verifier.verify(await token(overrides))).rejects.toBeInstanceOf(InvalidAccessTokenError);
  });

  it('rejects a token signed by another key', async () => {
    await expect(verifier.verify(await token({ key: otherKey }))).rejects.toBeInstanceOf(InvalidAccessTokenError);
  });

  it('rejects garbage', async () => {
    await expect(verifier.verify('not-a-jwt')).rejects.toBeInstanceOf(InvalidAccessTokenError);
  });
});
