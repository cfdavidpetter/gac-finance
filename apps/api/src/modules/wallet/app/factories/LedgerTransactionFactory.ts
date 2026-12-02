import type { Operation } from '../../domain/aggregates/Operation.js';
import { LedgerAccountRef } from '../../domain/vo/LedgerAccountRef.js';
import type { LedgerTransactionRequest } from '../ports/Ledger.js';

/**
 * Operation -> ledger postings. A deposit comes from external funding; a transfer from the sender's wallet.
 * A reversal is not posted from here: the ledger reverts the original transaction itself.
 */
export const LedgerTransactionFactory = {
  forOperation(operation: Operation): LedgerTransactionRequest {
    if (operation.type === 'REVERSAL' || !operation.destinationWalletId) {
      throw new Error(`operation ${operation.id.value} is not posted with postings`);
    }
    const from = operation.sourceWalletId ? LedgerAccountRef.userWallet(operation.sourceWalletId) : LedgerAccountRef.externalFunding();
    return {
      reference: operation.ledgerReference,
      postings: [{ from, to: LedgerAccountRef.userWallet(operation.destinationWalletId), amount: operation.amount }],
      metadata: { operationId: operation.id.value, type: operation.type, initiatedBy: operation.initiatedBy },
    };
  },
};
