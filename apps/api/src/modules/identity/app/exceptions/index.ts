import { BadRequestException, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@gac/core';
import { ErrorCodes } from '@gac/contracts';

export class InvalidCredentialsException extends UnauthorizedException {
  constructor() {
    super([{ code: ErrorCodes.INVALID_CREDENTIALS, message: 'Invalid email or password' }]);
  }
}

export class InvalidRefreshTokenException extends UnauthorizedException {
  constructor() {
    super([{ code: ErrorCodes.INVALID_REFRESH_TOKEN, message: 'Session expired, sign in again' }]);
  }
}

export class PasswordRejectedException extends BadRequestException {
  constructor(reason: string) {
    super([{ code: ErrorCodes.PASSWORD_REJECTED, message: reason }]);
  }
}

export class IdentityProviderUnavailableException extends ServiceUnavailableException {
  constructor() {
    super([{ code: ErrorCodes.IDENTITY_PROVIDER_UNAVAILABLE, message: 'Identity provider is unavailable, try again later' }]);
  }
}

export class UserNotFoundException extends NotFoundException {
  constructor() {
    super([{ code: ErrorCodes.USER_NOT_FOUND, message: 'User not found' }]);
  }
}
