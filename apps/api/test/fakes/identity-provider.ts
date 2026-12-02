import { vi } from 'vitest';
import type { IdentityProvider, TokenSet } from '../../src/modules/identity/app/ports/IdentityProvider.js';

export const tokens: TokenSet = { accessToken: 'at', refreshToken: 'rt', expiresIn: 300, refreshExpiresIn: 1800 };

export function fakeIdentity() {
  return {
    createUser: vi.fn<IdentityProvider['createUser']>(),
    deleteUser: vi.fn<IdentityProvider['deleteUser']>(),
    signIn: vi.fn<IdentityProvider['signIn']>().mockResolvedValue(tokens),
    verifyCredentials: vi.fn<IdentityProvider['verifyCredentials']>(),
    refresh: vi.fn<IdentityProvider['refresh']>().mockResolvedValue(tokens),
    signOut: vi.fn<IdentityProvider['signOut']>().mockResolvedValue(undefined),
  } satisfies IdentityProvider;
}

export const expectedResponse = { accessToken: 'at', refreshToken: 'rt', tokenType: 'Bearer', expiresIn: 300, refreshExpiresIn: 1800 };
