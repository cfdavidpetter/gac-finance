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

/** Only a POSTED deposit or transfer can be given back: nothing moved otherwise, and a reversal is final. */
export class OperationNotReversibleException extends DomainException {
  constructor(reason: string) {
    super(ErrorCodes.OPERATION_NOT_REVERSIBLE, `Operation cannot be reversed: ${reason}`, 422);
  }
}

/** A reversal already gave it back, or is still on its way. Also raised by the repository on the unique index. */
export class OperationAlreadyReversedException extends DomainException {
  constructor() {
    super(ErrorCodes.OPERATION_ALREADY_REVERSED, 'Operation was already reversed', 409);
  }
}

/** The money is no longer where it went. Says nothing about the other person's balance. */
export class ReversalNotCoveredException extends DomainException {
  constructor() {
    super(ErrorCodes.REVERSAL_NOT_COVERED, 'The money was already used and cannot be given back', 422);
  }
}
