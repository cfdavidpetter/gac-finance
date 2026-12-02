import type { OperationStatus, OperationType } from '../../domain/aggregates/Operation.js';

/** An operation that touched a wallet, with the names of who owns each side. */
export type ActivityEntry = {
  id: string;
  type: OperationType;
  status: OperationStatus;
  amountCents: string;
  sourceWalletId: string | null;
  destinationWalletId: string | null;
  initiatedBy: string;
  /** Status of the reversal that gave it back or is giving it back. Null when there is none (a FAILED one moved nothing). */
  reversalStatus: 'PENDING' | 'POSTED' | null;
  sourceOwnerName: string | null;
  destinationOwnerName: string | null;
  description: string | null;
  createdAt: Date;
};

/**
 * Recent activity of a wallet, newest first: everything its owner started on it (any status), plus what someone
 * else did to it that the ledger confirmed: transfers received, and reversals that took money back or gave it
 * back. Money on its way in is not shown until it arrives.
 */
export interface ActivityReader {
  recentFor(wallet: { id: string; userId: string }, limit: number): Promise<ActivityEntry[]>;
}
