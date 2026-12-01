import type { Clock, Logger, UnitOfWork, UseCase } from '@gac/core';
import type { UserResponse } from '@gac/contracts';
import { User } from '../../domain/aggregates/User.js';
import { EmailAlreadyRegisteredException } from '../../domain/exceptions/EmailAlreadyRegisteredException.js';
import type { UserRepository } from '../../domain/repositories/UserRepository.js';
import type { SignUpProps, SignUpRequest } from '../dtos/inputs.js';
import { toUserResponse } from '../mappers/responses.js';
import type { IdentityProvider } from '../ports/IdentityProvider.js';

type Identity = { subject: string; createdNow: boolean };

/**
 * Creates the user in the identity provider, then locally (users row + identity.user_registered in the
 * outbox, same transaction). If the local write fails, an identity created by this call is deleted.
 *
 * An identity can exist without a local user (a timeout after the provider created it, or a failed
 * compensation). Signing up again with the same email and password completes that registration.
 */
export class SignUpUseCase implements UseCase<SignUpRequest, UserResponse> {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly users: UserRepository,
    private readonly identity: IdentityProvider,
    private readonly clock: Clock,
    private readonly logger: Logger,
  ) {}

  async execute(request: SignUpRequest): Promise<UserResponse> {
    const { email, firstName, lastName } = request.props;

    if (await this.users.existsByEmail(email)) throw new EmailAlreadyRegisteredException();

    const { subject, createdNow } = await this.createOrRecoverIdentity(request.props);

    try {
      const user = await this.uow.run(async (scope) => {
        const created = User.register({ subject, email, firstName, lastName, now: this.clock.now() });
        scope.registerNew(created);
        return created;
      });
      return toUserResponse(user);
    } catch (error) {
      // A recovered identity existed before this call: never delete it.
      if (createdNow) await this.compensate(subject, error);
      throw error;
    }
  }

  private async createOrRecoverIdentity({ email, password, firstName, lastName }: SignUpProps): Promise<Identity> {
    try {
      const { subject } = await this.identity.createUser({ email, password, firstName, lastName });
      return { subject, createdNow: true };
    } catch (error) {
      if (!(error instanceof EmailAlreadyRegisteredException)) throw error;

      // No local user, but the provider knows the email. The right password proves it is the same person.
      const verified = await this.identity.verifyCredentials({ email, password });
      if (!verified) throw error;

      this.logger.warn('sign up recovered an identity that had no local user', { subject: verified.subject });
      return { subject: verified.subject, createdNow: false };
    }
  }

  private async compensate(subject: string, cause: unknown): Promise<void> {
    try {
      await this.identity.deleteUser(subject);
    } catch (compensationError) {
      // Signing up again with the same email and password recovers this identity.
      this.logger.error('sign up compensation failed: identity left without a local user', {
        subject,
        cause: String(cause),
        compensationError: String(compensationError),
      });
    }
  }
}
