import { DomainException } from '@gac/core';
import { ErrorCodes } from '@gac/contracts';

export class WalletNotActiveException extends DomainException {
  constructor() {
    super(ErrorCodes.WALLET_NOT_ACTIVE, 'Wallet is not active', 409);
  }
}

export class InvalidAmountException extends DomainException {
  constructor(limits: { minCents: number; maxCents: number }) {
    super(ErrorCodes.INVALID_AMOUNT, `Amount must be between ${limits.minCents} and ${limits.maxCents} cents`, 400);
  }
}

/** Not enough money for the transfer, including when the balance is already negative. */
export class InsufficientBalanceException extends DomainException {
  /** `shortfallCents` is unknown when the ledger is the one refusing (another transfer got there first). */
  constructor(readonly shortfallCents: bigint | null = null) {
    super(
      ErrorCodes.INSUFFICIENT_BALANCE,
      shortfallCents === null ? 'Insufficient balance' : `Insufficient balance: ${shortfallCents} cents missing`,
      422,
    );
  }
}

export class SelfTransferException extends DomainException {
  constructor() {
    super(ErrorCodes.SELF_TRANSFER_NOT_ALLOWED, 'Cannot transfer to your own wallet', 422);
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
