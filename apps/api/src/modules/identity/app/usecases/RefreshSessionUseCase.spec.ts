import { BadRequestException } from '@gac/core';
import { describe, expect, it } from 'vitest';
import { expectedResponse, fakeIdentity } from '../../../../../test/fakes/identity-provider.js';
import { RefreshSessionRequest } from '../dtos/inputs.js';
import { InvalidRefreshTokenException } from '../exceptions/index.js';
import { RefreshSessionUseCase } from './RefreshSessionUseCase.js';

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
