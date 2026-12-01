import { DomainEvent } from '@gac/core';

export type UserRegisteredPayload = {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
};

/** Consumed later by the wallet module to provision the user's wallet. */
export class UserRegistered extends DomainEvent<UserRegisteredPayload> {
  static readonly TYPE = 'identity.user_registered';

  constructor(payload: UserRegisteredPayload, occurredOn: Date) {
    super(UserRegistered.TYPE, payload, occurredOn);
  }
}
