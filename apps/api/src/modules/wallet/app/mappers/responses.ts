import type { ActivityItem, OperationResponse, WalletResponse } from '@gac/contracts';
import type { Operation } from '../../domain/aggregates/Operation.js';
import type { Wallet } from '../../domain/aggregates/Wallet.js';
import type { Money } from '../../domain/vo/Money.js';
import type { ActivityEntry } from '../ports/ActivityReader.js';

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

/** Seen from `walletId`: what left it is OUT, what came in is IN; the counterparty is the other side. */
export function toActivityItem(entry: ActivityEntry, walletId: string): ActivityItem {
  const direction = entry.sourceWalletId === walletId ? 'OUT' : 'IN';
  const counterpartyName = direction === 'OUT' ? entry.destinationOwnerName : entry.sourceOwnerName;
  return {
    id: entry.id,
    type: entry.type,
    direction,
    status: entry.status,
    amountCents: entry.amountCents,
    currency: 'BRL',
    counterparty: entry.type === 'TRANSFER' && counterpartyName ? { name: counterpartyName } : null,
    description: entry.description,
    createdAt: entry.createdAt.toISOString(),
  };
}
