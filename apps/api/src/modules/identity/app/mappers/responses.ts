import type { TokenSetResponse, UserResponse, UserSearchResult } from '@gac/contracts';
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

/** Enough to tell two people with the same name apart, without handing out their address. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  const local = email.slice(0, at);
  const visible = local.length > 3 ? 2 : 1;
  return `${local.slice(0, visible)}•••${email.slice(at)}`;
}

export function toUserSearchResult(user: User): UserSearchResult {
  return { id: user.id.value, name: `${user.firstName} ${user.lastName}`, maskedEmail: maskEmail(user.email) };
}
