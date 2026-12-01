import { BadRequestException } from '@gac/core';
import { describe, expect, it, vi } from 'vitest';
import { RefreshSessionRequest, SignInRequest, SignOutRequest } from '../dtos/inputs.js';
import { InvalidCredentialsException, InvalidRefreshTokenException } from '../exceptions/index.js';
import type { IdentityProvider, TokenSet } from '../ports/IdentityProvider.js';
import { RefreshSessionUseCase } from './RefreshSessionUseCase.js';
import { SignInUseCase } from './SignInUseCase.js';
import { SignOutUseCase } from './SignOutUseCase.js';

const tokens: TokenSet = { accessToken: 'at', refreshToken: 'rt', expiresIn: 300, refreshExpiresIn: 1800 };

function fakeIdentity() {
  return {
    createUser: vi.fn<IdentityProvider['createUser']>(),
    deleteUser: vi.fn<IdentityProvider['deleteUser']>(),
    signIn: vi.fn<IdentityProvider['signIn']>().mockResolvedValue(tokens),
    verifyCredentials: vi.fn<IdentityProvider['verifyCredentials']>(),
    refresh: vi.fn<IdentityProvider['refresh']>().mockResolvedValue(tokens),
    signOut: vi.fn<IdentityProvider['signOut']>().mockResolvedValue(undefined),
  } satisfies IdentityProvider;
}

const expectedResponse = { accessToken: 'at', refreshToken: 'rt', tokenType: 'Bearer', expiresIn: 300, refreshExpiresIn: 1800 };

describe('SignInUseCase', () => {
  it('signs in with the normalized email and returns the token set', async () => {
    const identity = fakeIdentity();
    const result = await new SignInUseCase(identity).execute(new SignInRequest({ email: 'ANA@gac.dev', password: 'Secret123' }));
    expect(identity.signIn).toHaveBeenCalledWith({ email: 'ana@gac.dev', password: 'Secret123' });
    expect(result).toEqual(expectedResponse);
  });

  it('propagates invalid credentials', async () => {
    const identity = fakeIdentity();
    identity.signIn.mockRejectedValue(new InvalidCredentialsException());
    await expect(
      new SignInUseCase(identity).execute(new SignInRequest({ email: 'ana@gac.dev', password: 'wrong' })),
    ).rejects.toBeInstanceOf(InvalidCredentialsException);
  });

  it('requires email and password', () => {
    expect(() => new SignInRequest({ email: 'ana@gac.dev' })).toThrow(BadRequestException);
    expect(() => new SignInRequest({ password: 'x' })).toThrow(BadRequestException);
  });
});

describe('RefreshSessionUseCase', () => {
  it('returns a new token set', async () => {
    const identity = fakeIdentity();
    const result = await new RefreshSessionUseCase(identity).execute(new RefreshSessionRequest({ refreshToken: 'rt-old' }));
    expect(identity.refresh).toHaveBeenCalledWith('rt-old');
    expect(result).toEqual(expectedResponse);
  });

  it('propagates an invalid refresh token', async () => {
    const identity = fakeIdentity();
    identity.refresh.mockRejectedValue(new InvalidRefreshTokenException());
    await expect(
      new RefreshSessionUseCase(identity).execute(new RefreshSessionRequest({ refreshToken: 'rt' })),
    ).rejects.toBeInstanceOf(InvalidRefreshTokenException);
  });

  it('requires a refresh token', () => {
    expect(() => new RefreshSessionRequest({ refreshToken: '' })).toThrow(BadRequestException);
  });
});

describe('SignOutUseCase', () => {
  it('revokes the refresh token', async () => {
    const identity = fakeIdentity();
    await new SignOutUseCase(identity).execute(new SignOutRequest({ refreshToken: 'rt' }));
    expect(identity.signOut).toHaveBeenCalledWith('rt');
  });
});
