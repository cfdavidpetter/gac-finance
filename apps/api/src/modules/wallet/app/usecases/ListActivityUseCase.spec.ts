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
  const reader = { recentFor: vi.fn().mockResolvedValue(entries(wallet.id.value)) };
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
    expect(reader.recentFor).toHaveBeenCalledWith({ id: wallet.id.value, userId }, 3);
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
        createdAt: NOW.toISOString(),
      },
    ]);
  });

  it('answers WALLET_NOT_FOUND while the wallet does not exist', async () => {
    const useCase = new ListActivityUseCase(new InMemoryWalletDb(), { recentFor: vi.fn() });
    await expect(useCase.execute(new ListActivityRequest({ userId }))).rejects.toBeInstanceOf(WalletNotFoundException);
  });
});
