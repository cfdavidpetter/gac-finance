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

export type OperationStatus = 'PENDING' | 'POSTED' | 'FAILED';

/** Response of POST /wallet/deposits: 201 when POSTED, 202 when still PENDING. */
export type OperationResponse = {
  id: string;
  type: 'DEPOSIT';
  status: OperationStatus;
  amountCents: Cents;
  currency: 'BRL';
  createdAt: string;
};

/** Deposit limits per operation, in cents. Shared so the form validates the same range as the API. */
export const DepositLimits = {
  minCents: 100,
  maxCents: 5_000_000,
} as const;
