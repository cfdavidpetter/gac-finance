import type { UseCase } from '@gac/core';
import type { SignOutRequest } from '../dtos/inputs.js';
import type { IdentityProvider } from '../ports/IdentityProvider.js';

export class SignOutUseCase implements UseCase<SignOutRequest, void> {
  constructor(private readonly identity: IdentityProvider) {}

  async execute(request: SignOutRequest): Promise<void> {
    await this.identity.signOut(request.props.refreshToken);
  }
}
