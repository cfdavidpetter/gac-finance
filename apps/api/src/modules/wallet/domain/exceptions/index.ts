import { DomainException } from '@gac/core';
import { DepositLimits, ErrorCodes } from '@gac/contracts';

export class WalletNotActiveException extends DomainException {
  constructor() {
    super(ErrorCodes.WALLET_NOT_ACTIVE, 'Wallet is not active', 409);
  }
}

export class InvalidAmountException extends DomainException {
  constructor() {
    super(ErrorCodes.INVALID_AMOUNT, `Amount must be between ${DepositLimits.minCents} and ${DepositLimits.maxCents} cents`, 400);
  }
}

export class IdempotencyKeyReusedException extends DomainException {
  constructor() {
    super(ErrorCodes.IDEMPOTENCY_KEY_REUSED, 'Idempotency key already used with a different request', 422);
  }
}

/** A second wallet for the same user. Raised by the repository on the unique constraint. */
export class WalletAlreadyExistsException extends DomainException {
  constructor() {
    super(ErrorCodes.CONFLICT, 'Wallet already exists for this user', 409);
  }
}

/** A second operation with the same idempotency key. Raised by the repository on the unique constraint. */
export class DuplicateIdempotencyKeyException extends DomainException {
  constructor() {
    super(ErrorCodes.CONFLICT, 'Operation already exists for this idempotency key', 409);
  }
}
