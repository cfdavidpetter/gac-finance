import type { LedgerAccountRef } from '../../domain/vo/LedgerAccountRef.js';
import type { Currency, Money } from '../../domain/vo/Money.js';

export type LedgerPosting = { from: LedgerAccountRef; to: LedgerAccountRef; amount: Money };

export type LedgerTransactionRequest = {
  /** Unique in the ledger: posting the same reference twice never moves money twice. */
  reference: string;
  postings: LedgerPosting[];
  metadata: Record<string, string>;
};

/** Rejection code every adapter uses when the source account does not have enough money. */
export const INSUFFICIENT_FUNDS = 'INSUFFICIENT_FUNDS';

/**
 * - posted: the ledger has the transaction (now, or from an earlier call with the same reference);
 * - rejected: the ledger refused it and nothing moved (`code` is INSUFFICIENT_FUNDS when the money is not there);
 * - unknown: no conclusive answer (timeout, 5xx). The transaction may or may not exist.
 */
export type LedgerPostResult =
  | { kind: 'posted'; ledgerTransactionId: string }
  | { kind: 'rejected'; code: string; message: string }
  | { kind: 'unknown'; reason: string };

/** Creates the ledger account of a wallet. Idempotent. Throws LedgerUnavailableException on failure. */
export interface LedgerAccountProvisioner {
  provision(account: LedgerAccountRef, metadata: Record<string, string>): Promise<void>;
}

/** Never throws: every outcome is a LedgerPostResult. */
export interface LedgerTransactionWriter {
  post(transaction: LedgerTransactionRequest): Promise<LedgerPostResult>;
}

/** Throws LedgerUnavailableException when the ledger cannot answer. An unknown account has balance zero. */
export interface LedgerBalanceReader {
  balanceOf(account: LedgerAccountRef, currency: Currency): Promise<Money>;
}
