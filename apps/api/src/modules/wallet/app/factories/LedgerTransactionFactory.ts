import type { Operation } from '../../domain/aggregates/Operation.js';
import { LedgerAccountRef } from '../../domain/vo/LedgerAccountRef.js';
import type { LedgerTransactionRequest } from '../ports/Ledger.js';

/** Operation -> ledger postings. A deposit comes from external funding; a transfer from the sender's wallet. */
export const LedgerTransactionFactory = {
  forOperation(operation: Operation): LedgerTransactionRequest {
    const from = operation.sourceWalletId ? LedgerAccountRef.userWallet(operation.sourceWalletId) : LedgerAccountRef.externalFunding();
    return {
      reference: operation.ledgerReference,
      postings: [{ from, to: LedgerAccountRef.userWallet(operation.destinationWalletId), amount: operation.amount }],
      metadata: { operationId: operation.id.value, type: operation.type, initiatedBy: operation.initiatedBy },
    };
  },
};
