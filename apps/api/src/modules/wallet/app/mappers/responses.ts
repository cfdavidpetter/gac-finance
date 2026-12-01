import type { OperationResponse, WalletResponse } from '@gac/contracts';
import type { Operation } from '../../domain/aggregates/Operation.js';
import type { Wallet } from '../../domain/aggregates/Wallet.js';
import type { Money } from '../../domain/vo/Money.js';

export function toWalletResponse(wallet: Wallet, balance: Money | null): WalletResponse {
  return {
    id: wallet.id.value,
    status: wallet.status,
    currency: wallet.currency,
    balanceCents: balance ? balance.toString() : null,
  };
}

export function toOperationResponse(operation: Operation): OperationResponse {
  return {
    id: operation.id.value,
    type: operation.type,
    status: operation.status,
    amountCents: operation.amount.toString(),
    currency: operation.amount.currency,
    createdAt: operation.createdAt.toISOString(),
  };
}
