export type TokenSet = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresIn: number;
};

export type CreateIdentityInput = {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
};

/**
 * External identity provider (Keycloak today). Error contract every adapter must honor:
 * - createUser: EmailAlreadyRegisteredException when the email exists; PasswordRejectedException when the
 *   provider's password policy refuses it.
 * - signIn: InvalidCredentialsException for wrong email/password or a disabled/locked account.
 * - refresh: InvalidRefreshTokenException for an expired, revoked or unknown token.
 * - any method: IdentityProviderUnavailableException when the provider cannot be reached or fails (5xx).
 */
export interface IdentityProvider {
  createUser(input: CreateIdentityInput): Promise<{ subject: string }>;
  /** Idempotent: deleting a missing user succeeds. Used to compensate a failed sign up. */
  deleteUser(subject: string): Promise<void>;
  signIn(input: { email: string; password: string }): Promise<TokenSet>;
  /**
   * Checks email and password without opening a session for the caller.
   * Returns the subject when they match, null when they do not.
   */
  verifyCredentials(input: { email: string; password: string }): Promise<{ subject: string } | null>;
  refresh(refreshToken: string): Promise<TokenSet>;
  /** Revokes the session of the refresh token. Idempotent. */
  signOut(refreshToken: string): Promise<void>;
}
