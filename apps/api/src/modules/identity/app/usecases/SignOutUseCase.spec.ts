import { describe, expect, it } from 'vitest';
import { fakeIdentity } from '../../../../../test/fakes/identity-provider.js';
import { SignOutRequest } from '../dtos/inputs.js';
import { SignOutUseCase } from './SignOutUseCase.js';

describe('SignOutUseCase', () => {
  it('revokes the refresh token', async () => {
    const identity = fakeIdentity();
    await new SignOutUseCase(identity).execute(new SignOutRequest({ refreshToken: 'rt' }));
    expect(identity.signOut).toHaveBeenCalledWith('rt');
  });
});
