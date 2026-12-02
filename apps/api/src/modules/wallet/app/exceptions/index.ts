import { HttpException, NotFoundException, ServiceUnavailableException } from '@gac/core';
import { ErrorCodes } from '@gac/contracts';

/** The wallet is created right after sign up, asynchronously: for a moment it may not exist yet. */
export class WalletNotFoundException extends NotFoundException {
  constructor() {
    super([{ code: ErrorCodes.WALLET_NOT_FOUND, message: 'Wallet not found' }]);
  }
}

/** No wallet for the chosen recipient (unknown user, or a wallet still being created). */
export class RecipientNotFoundException extends NotFoundException {
  constructor() {
    super([{ code: ErrorCodes.RECIPIENT_NOT_FOUND, message: 'Recipient not found' }]);
  }
}

export class LedgerUnavailableException extends ServiceUnavailableException {
  constructor() {
    super([{ code: ErrorCodes.LEDGER_UNAVAILABLE, message: 'Ledger is unavailable, try again later' }]);
  }
}

export class LedgerRejectedException extends HttpException {
  constructor(reason: string) {
    super([{ code: ErrorCodes.LEDGER_REJECTED, message: `Operation refused by the ledger: ${reason}` }], 422);
  }
}

/** Unknown, or not one the caller may reverse: both look the same, so ids of other people's operations leak nothing. */
export class OperationNotFoundException extends NotFoundException {
  constructor() {
    super([{ code: ErrorCodes.OPERATION_NOT_FOUND, message: 'Operation not found' }]);
  }
}
