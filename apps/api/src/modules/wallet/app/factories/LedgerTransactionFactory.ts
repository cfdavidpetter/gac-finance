import type { Operation } from '../../domain/aggregates/Operation.js';
import { LedgerAccountRef } from '../../domain/vo/LedgerAccountRef.js';
import type { LedgerTransactionRequest } from '../ports/Ledger.js';

/** Operation -> ledger postings. */
export const LedgerTransactionFactory = {
  forOperation(operation: Operation): LedgerTransactionRequest {
    return {
      reference: operation.ledgerReference,
      postings: [
        { from: LedgerAccountRef.externalFunding(), to: LedgerAccountRef.userWallet(operation.walletId), amount: operation.amount },
      ],
      metadata: { operationId: operation.id.value, type: operation.type, initiatedBy: operation.initiatedBy },
    };
  },
};
