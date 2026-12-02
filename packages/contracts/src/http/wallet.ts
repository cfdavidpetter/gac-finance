/** Money travels as a string of integer cents ("10050" = R$ 100,50), so no precision is lost in JSON. */
export type Cents = string;

export type WalletStatus = 'PROVISIONING' | 'ACTIVE' | 'BLOCKED';

/** GET /wallet */
export type WalletResponse = {
  id: string;
  status: WalletStatus;
  currency: 'BRL';
  /** Null while the wallet is not ACTIVE. Can be negative. */
  balanceCents: Cents | null;
};

/** POST /wallet/deposits (header Idempotency-Key required) */
export type DepositBody = {
  amountCents: Cents;
};

/** POST /wallet/transfers (header Idempotency-Key required). `recipientId` comes from GET /users/search. */
export type TransferBody = {
  recipientId: string;
  amountCents: Cents;
  description?: string;
};

/** REVERSAL gives back the money of a DEPOSIT or TRANSFER, with a new ledger transaction. */
export type OperationType = 'DEPOSIT' | 'TRANSFER' | 'REVERSAL';

export type OperationStatus = 'PENDING' | 'POSTED' | 'FAILED';

/** Response of POST /wallet/deposits, /wallet/transfers and the reversals: 201 when POSTED, 202 when still PENDING. */
export type OperationResponse = {
  id: string;
  type: OperationType;
  status: OperationStatus;
  amountCents: Cents;
  currency: 'BRL';
  /** For a REVERSAL, the operation it gives back. */
  reversesOperationId: string | null;
  createdAt: string;
};

/**
 * POST /wallet/operations/:id/reversal (header Idempotency-Key required). Only who made the operation, and only
 * while the money is still where it went: it never takes a wallet below zero.
 */
export type ReversalBody = Record<string, never>;

/**
 * POST /admin/operations/:id/reversal (header Idempotency-Key required, role wallet-operator). For inconsistencies:
 * gives the money back even when it was spent, leaving that wallet negative until a deposit covers it.
 */
export type OperatorReversalBody = {
  reason: string;
};

/** One line of GET /wallet/activity, seen from the caller's wallet. */
export type ActivityItem = {
  id: string;
  type: OperationType;
  /** IN: money came into the caller's wallet. OUT: it left. */
  direction: 'IN' | 'OUT';
  status: OperationStatus;
  amountCents: Cents;
  currency: 'BRL';
  /** The other person of a transfer, or of the transfer a reversal gives back. Null for deposits. */
  counterparty: { name: string } | null;
  /** The transfer's message, or a reversal's reason. */
  description: string | null;
  /** A POSTED deposit or transfer that a POSTED reversal gave back. */
  reversed: boolean;
  /** The caller may ask for its reversal now (made by them, POSTED, not reversed or being reversed). */
  reversible: boolean;
  createdAt: string;
};

/** GET /wallet/activity: the most recent first. */
export type ActivityResponse = {
  items: ActivityItem[];
};

/** Deposit limits per operation, in cents. Shared so the form validates the same range as the API. */
export const DepositLimits = {
  minCents: 100,
  maxCents: 5_000_000,
} as const;

export const TransferLimits = {
  minCents: 1,
  maxCents: 5_000_000,
  descriptionMaxLength: 140,
} as const;

export const ReversalLimits = {
  reasonMinLength: 3,
  reasonMaxLength: 140,
} as const;

/**
 * GET /wallet/statement?from=YYYY-MM-DD&to=YYYY-MM-DD&cursor=...
 * `from` and `to` are calendar days in São Paulo time, both included; without them, the last 30 days.
 * Newest first, one page at a time: ask again with `nextCursor` until it is null.
 */
export type StatementResponse = {
  from: string;
  to: string;
  items: ActivityItem[];
  nextCursor: string | null;
  /** Confirmed operations of the whole period, not only of this page. */
  totals: { inCents: Cents; outCents: Cents };
};

/** GET /wallet/statement/export?from=...&to=... answers the whole period as CSV (Excel pt-BR: `;` and decimal comma). */
export const StatementLimits = {
  pageSize: 20,
  defaultDays: 30,
  /** Longest period, in days, for a page or an export. */
  maxDays: 366,
  timeZone: 'America/Sao_Paulo',
} as const;

export const ActivityLimits = {
  maxItems: 3,
} as const;
