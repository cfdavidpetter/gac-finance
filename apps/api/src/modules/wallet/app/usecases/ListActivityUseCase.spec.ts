import { describe, expect, it, vi } from 'vitest';
import { InMemoryWalletDb } from '../../../../../test/fakes/wallet-db.js';
import { Wallet } from '../../domain/aggregates/Wallet.js';
import { ListActivityRequest } from '../dtos/inputs.js';
import { WalletNotFoundException } from '../exceptions/index.js';
import type { ActivityEntry } from '../ports/ActivityReader.js';
import { ListActivityUseCase } from './ListActivityUseCase.js';

const userId = '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f';
const NOW = new Date('2026-12-01T12:00:00Z');
const OTHER_WALLET = '0f1e2d3c-4b5a-4968-8776-5a4b3c2d1e0f';

/** `entries` receives the caller's wallet id, so each test can place it on either side. */
async function setup(entries: (walletId: string) => ActivityEntry[] = () => []) {
  const db = new InMemoryWalletDb();
  const wallet = Wallet.open({ userId, now: NOW });
  await db.run(async (scope) => scope.registerNew(wallet));
  const reader = { list: vi.fn().mockResolvedValue(entries(wallet.id.value)), totals: vi.fn() };
  const useCase = new ListActivityUseCase(db, reader);
  return { wallet, reader, list: () => useCase.execute(new ListActivityRequest({ userId })) };
}

function entry(over: Partial<ActivityEntry>): ActivityEntry {
  return {
    id: '5d6e7f80-91a2-4b3c-8d4e-5f6a7b8c9d0e',
    type: 'TRANSFER',
    status: 'POSTED',
    amountCents: '2500',
    sourceWalletId: null,
    destinationWalletId: OTHER_WALLET,
    initiatedBy: userId,
    reversalStatus: null,
    sourceOwnerName: 'Ana Souza',
    destinationOwnerName: 'Bruno Lima',
    description: null,
    createdAt: NOW,
    ...over,
  };
}

describe('ListActivityUseCase', () => {
  it("asks for the last 3 operations of the caller's wallet", async () => {
    const { wallet, reader, list } = await setup();
    expect(await list()).toEqual({ items: [] });
    expect(reader.list).toHaveBeenCalledWith({ wallet: { id: wallet.id.value, userId }, limit: 3 });
  });

  it('a transfer sent is OUT, with the recipient as counterparty', async () => {
    const { list } = await setup((me) => [entry({ sourceWalletId: me, destinationWalletId: OTHER_WALLET, description: 'Almoço' })]);
    expect((await list()).items[0]).toMatchObject({ direction: 'OUT', counterparty: { name: 'Bruno Lima' }, description: 'Almoço' });
  });

  it('a transfer received is IN, with the sender as counterparty', async () => {
    const { list } = await setup((me) => [entry({ sourceWalletId: OTHER_WALLET, destinationWalletId: me })]);
    expect((await list()).items[0]).toMatchObject({ type: 'TRANSFER', direction: 'IN', counterparty: { name: 'Ana Souza' } });
  });

  it('a deposit is IN, with no counterparty', async () => {
    const { list } = await setup((me) => [
      entry({ type: 'DEPOSIT', sourceWalletId: null, destinationWalletId: me, sourceOwnerName: null, destinationOwnerName: 'Ana Souza' }),
    ]);
    expect((await list()).items).toEqual([
      {
        id: '5d6e7f80-91a2-4b3c-8d4e-5f6a7b8c9d0e',
        type: 'DEPOSIT',
        direction: 'IN',
        status: 'POSTED',
        amountCents: '2500',
        currency: 'BRL',
        counterparty: null,
        description: null,
        reversed: false,
        reversible: true,
        createdAt: NOW.toISOString(),
      },
    ]);
  });

  describe('reversals', () => {
    it('the reversal of a transfer I sent is IN, with the recipient as counterparty and the reason', async () => {
      const { list } = await setup((me) => [
        entry({ type: 'REVERSAL', sourceWalletId: OTHER_WALLET, destinationWalletId: me, description: 'Fraud reported' }),
      ]);
      expect((await list()).items[0]).toMatchObject({
        type: 'REVERSAL',
        direction: 'IN',
        counterparty: { name: 'Ana Souza' },
        description: 'Fraud reported',
        reversible: false,
      });
    });

    it('the reversal of a transfer I received is OUT, with the sender as counterparty', async () => {
      const { list } = await setup((me) => [
        entry({ type: 'REVERSAL', sourceWalletId: me, destinationWalletId: OTHER_WALLET, initiatedBy: OTHER_WALLET }),
      ]);
      expect((await list()).items[0]).toMatchObject({ direction: 'OUT', counterparty: { name: 'Bruno Lima' } });
    });

    it('the reversal of a deposit is OUT, with no counterparty', async () => {
      const { list } = await setup((me) => [
        entry({ type: 'REVERSAL', sourceWalletId: me, destinationWalletId: null, destinationOwnerName: null }),
      ]);
      expect((await list()).items[0]).toMatchObject({ direction: 'OUT', counterparty: null });
    });

    it('an operation given back is reversed and no longer reversible; one being given back is neither', async () => {
      const { list } = await setup((me) => [
        entry({ id: '1a1a1a1a-1a1a-4a1a-8a1a-1a1a1a1a1a1a', sourceWalletId: me, reversalStatus: 'POSTED' }),
        entry({ id: '2b2b2b2b-2b2b-4b2b-8b2b-2b2b2b2b2b2b', sourceWalletId: me, reversalStatus: 'PENDING' }),
      ]);
      const [given, giving] = (await list()).items;
      expect(given).toMatchObject({ reversed: true, reversible: false });
      expect(giving).toMatchObject({ reversed: false, reversible: false });
    });

    it('only what I made and is POSTED is reversible: not a transfer I received, nor a PENDING or FAILED one', async () => {
      const someoneElse = '3c3c3c3c-3c3c-4c3c-8c3c-3c3c3c3c3c3c';
      const { list } = await setup((me) => [
        entry({ sourceWalletId: me }),
        entry({ sourceWalletId: OTHER_WALLET, destinationWalletId: me, initiatedBy: someoneElse }),
        entry({ sourceWalletId: me, status: 'PENDING' }),
        entry({ sourceWalletId: me, status: 'FAILED' }),
      ]);
      expect((await list()).items.map((i) => i.reversible)).toEqual([true, false, false, false]);
    });
  });

  it('answers WALLET_NOT_FOUND while the wallet does not exist', async () => {
    const useCase = new ListActivityUseCase(new InMemoryWalletDb(), { list: vi.fn(), totals: vi.fn() });
    await expect(useCase.execute(new ListActivityRequest({ userId }))).rejects.toBeInstanceOf(WalletNotFoundException);
  });
});
