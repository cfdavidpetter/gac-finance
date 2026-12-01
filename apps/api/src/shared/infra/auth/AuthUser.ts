/** Authenticated caller, attached to the request by JwtAuthGuard. */
export type AuthUser = {
  /** Local users.id */
  id: string;
  /** Keycloak `sub` */
  subject: string;
  email?: string;
  roles: string[];
};

export const AUTH_USER_RESOLVER = Symbol('AUTH_USER_RESOLVER');

/** Maps a Keycloak subject to the local user id. Implemented by the identity module. */
export interface AuthUserResolver {
  userIdBySubject(subject: string): Promise<string | null>;
}
