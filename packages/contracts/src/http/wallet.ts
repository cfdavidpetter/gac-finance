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

export type OperationType = 'DEPOSIT' | 'TRANSFER';

export type OperationStatus = 'PENDING' | 'POSTED' | 'FAILED';

/** Response of POST /wallet/deposits and /wallet/transfers: 201 when POSTED, 202 when still PENDING. */
export type OperationResponse = {
  id: string;
  type: OperationType;
  status: OperationStatus;
  amountCents: Cents;
  currency: 'BRL';
  createdAt: string;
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
  /** The other person of a transfer. Null for deposits. */
  counterparty: { name: string } | null;
  description: string | null;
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

export const ActivityLimits = {
  maxItems: 3,
} as const;
