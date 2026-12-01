import type { UseCase } from '@gac/core';
import type { TokenSetResponse } from '@gac/contracts';
import type { SignInRequest } from '../dtos/inputs.js';
import { toTokenSetResponse } from '../mappers/responses.js';
import type { IdentityProvider } from '../ports/IdentityProvider.js';

export class SignInUseCase implements UseCase<SignInRequest, TokenSetResponse> {
  constructor(private readonly identity: IdentityProvider) {}

  async execute(request: SignInRequest): Promise<TokenSetResponse> {
    const { email, password } = request.props;
    return toTokenSetResponse(await this.identity.signIn({ email, password }));
  }
}
