import type { OperationStatus, OperationType } from '../../domain/aggregates/Operation.js';

/** An operation that touched a wallet, with the names of who owns each side. */
export type ActivityEntry = {
  id: string;
  type: OperationType;
  status: OperationStatus;
  amountCents: string;
  sourceWalletId: string | null;
  destinationWalletId: string;
  sourceOwnerName: string | null;
  destinationOwnerName: string | null;
  description: string | null;
  createdAt: Date;
};

/**
 * Recent activity of a wallet, newest first: everything its owner started (any status) and the transfers it
 * received that the ledger confirmed. Money on its way in is not shown until it arrives.
 */
export interface ActivityReader {
  recentFor(wallet: { id: string; userId: string }, limit: number): Promise<ActivityEntry[]>;
}
