import type { TokenSetResponse, UserResponse } from '@gac/contracts';
import type { User } from '../../domain/aggregates/User.js';
import type { TokenSet } from '../ports/IdentityProvider.js';

export function toUserResponse(user: User): UserResponse {
  return {
    id: user.id.value,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    createdAt: user.createdAt.toISOString(),
  };
}

export function toTokenSetResponse(tokens: TokenSet): TokenSetResponse {
  return {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    tokenType: 'Bearer',
    expiresIn: tokens.expiresIn,
    refreshExpiresIn: tokens.refreshExpiresIn,
  };
}
