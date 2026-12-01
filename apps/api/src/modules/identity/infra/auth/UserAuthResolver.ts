import type { AuthUserResolver } from '../../../../shared/infra/auth/AuthUser.js';
import type { UserRepository } from '../../domain/repositories/UserRepository.js';

/** Connects the global auth guard to the identity module: Keycloak subject -> local user id. */
export class UserAuthResolver implements AuthUserResolver {
  constructor(private readonly users: UserRepository) {}

  async userIdBySubject(subject: string): Promise<string | null> {
    const user = await this.users.findBySubject(subject);
    return user?.id.value ?? null;
  }
}
