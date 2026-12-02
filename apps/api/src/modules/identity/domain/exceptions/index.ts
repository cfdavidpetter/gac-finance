import { DomainException } from '@gac/core';
import { ErrorCodes } from '@gac/contracts';

export class EmailAlreadyRegisteredException extends DomainException {
  constructor() {
    super(ErrorCodes.EMAIL_ALREADY_REGISTERED, 'Email is already registered', 409);
  }
}
