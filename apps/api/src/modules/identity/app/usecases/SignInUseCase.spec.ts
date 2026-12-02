import { BadRequestException } from '@gac/core';
import { describe, expect, it } from 'vitest';
import { expectedResponse, fakeIdentity } from '../../../../../test/fakes/identity-provider.js';
import { SignInRequest } from '../dtos/inputs.js';
import { InvalidCredentialsException } from '../exceptions/index.js';
import { SignInUseCase } from './SignInUseCase.js';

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
