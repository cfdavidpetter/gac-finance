import type { UseCase } from '@gac/core';
import type { TokenSetResponse } from '@gac/contracts';
import type { RefreshSessionRequest } from '../dtos/inputs.js';
import { toTokenSetResponse } from '../mappers/responses.js';
import type { IdentityProvider } from '../ports/IdentityProvider.js';

export class RefreshSessionUseCase implements UseCase<RefreshSessionRequest, TokenSetResponse> {
  constructor(private readonly identity: IdentityProvider) {}

  async execute(request: RefreshSessionRequest): Promise<TokenSetResponse> {
    return toTokenSetResponse(await this.identity.refresh(request.props.refreshToken));
  }
}
