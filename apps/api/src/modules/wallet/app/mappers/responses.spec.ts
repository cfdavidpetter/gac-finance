import { describe, expect, it } from 'vitest';
import type { ActivityEntry } from '../ports/ActivityReader.js';
import { toActivityItem } from './responses.js';

const ANA = { walletId: crypto.randomUUID(), userId: crypto.randomUUID() };
const BRUNO = { walletId: crypto.randomUUID(), userId: crypto.randomUUID() };

function entry(over: Partial<ActivityEntry> = {}): ActivityEntry {
  return {
    id: crypto.randomUUID(),
    type: 'TRANSFER',
    status: 'POSTED',
    amountCents: '2500',
    sourceWalletId: ANA.walletId,
    destinationWalletId: BRUNO.walletId,
    initiatedBy: ANA.userId,
    reversalStatus: null,
    sourceOwnerName: 'Ana Souza',
    destinationOwnerName: 'Bruno Lima',
    description: 'Almoço',
    createdAt: new Date('2026-12-02T13:30:00Z'),
    ...over,
  };
}

describe('toActivityItem', () => {
  it('seen by the sender, a transfer goes OUT to the recipient and can be given back', () => {
    expect(toActivityItem(entry(), ANA)).toMatchObject({
      direction: 'OUT',
      counterparty: { name: 'Bruno Lima' },
      description: 'Almoço',
      currency: 'BRL',
      reversed: false,
      reversible: true,
      createdAt: '2026-12-02T13:30:00.000Z',
    });
  });

  it('seen by the recipient, the same transfer comes IN from the sender and is not theirs to give back', () => {
    expect(toActivityItem(entry(), BRUNO)).toMatchObject({ direction: 'IN', counterparty: { name: 'Ana Souza' }, reversible: false });
  });

  it('a deposit has no counterparty', () => {
    const deposit = entry({ type: 'DEPOSIT', sourceWalletId: null, destinationWalletId: ANA.walletId, sourceOwnerName: null, destinationOwnerName: 'Ana Souza' });
    expect(toActivityItem(deposit, ANA)).toMatchObject({ direction: 'IN', counterparty: null, reversible: true });
  });

  it('once given back it shows as reversed; while on its way it is only no longer offered', () => {
    expect(toActivityItem(entry({ reversalStatus: 'POSTED' }), ANA)).toMatchObject({ reversed: true, reversible: false });
    expect(toActivityItem(entry({ reversalStatus: 'PENDING' }), ANA)).toMatchObject({ reversed: false, reversible: false });
  });

  it('a reversal, or an operation that moved no money, is never offered', () => {
    expect(toActivityItem(entry({ type: 'REVERSAL' }), ANA).reversible).toBe(false);
    expect(toActivityItem(entry({ status: 'FAILED' }), ANA).reversible).toBe(false);
  });
});
