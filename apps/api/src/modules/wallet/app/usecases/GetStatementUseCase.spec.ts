import { InvalidValueException } from '@gac/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InMemoryWalletDb } from '../../../../../test/fakes/wallet-db.js';
import { Wallet } from '../../domain/aggregates/Wallet.js';
import { GetStatementRequest } from '../dtos/inputs.js';
import { WalletNotFoundException } from '../exceptions/index.js';
import { KeysetCursor } from '../../../../shared/app/pagination/KeysetCursor.js';
import type { ActivityEntry } from '../ports/ActivityReader.js';
import { GetStatementUseCase } from './GetStatementUseCase.js';

const userId = '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f';
const NOW = new Date('2026-12-02T15:00:00Z');

function entries(count: number, walletId: string): ActivityEntry[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    type: 'DEPOSIT',
    status: 'POSTED',
    amountCents: '100',
    sourceWalletId: null,
    destinationWalletId: walletId,
    initiatedBy: userId,
    reversalStatus: null,
    sourceOwnerName: null,
    destinationOwnerName: 'Ana Souza',
    description: null,
    createdAt: new Date(NOW.getTime() - i * 60_000),
  }));
}

describe('GetStatementUseCase', () => {
  let db: InMemoryWalletDb;
  let wallet: Wallet;
  const reader = { list: vi.fn(), totals: vi.fn() };
  const statement = (input: { from?: string; to?: string; cursor?: string } = {}) =>
    new GetStatementUseCase(db, reader, { now: () => NOW }).execute(new GetStatementRequest({ userId, ...input }));

  beforeEach(async () => {
    db = new InMemoryWalletDb();
    wallet = Wallet.open({ userId, now: NOW });
    await db.run(async (scope) => scope.registerNew(wallet));
    reader.list.mockReset().mockResolvedValue([]);
    reader.totals.mockReset().mockResolvedValue({ inCents: 150_000n, outCents: 2_500n });
  });

  it('asks for the period in São Paulo days, one more than a page, with the totals of the whole period', async () => {
    const result = await statement({ from: '2026-11-01', to: '2026-11-30' });

    const period = { startsAt: new Date('2026-11-01T03:00:00Z'), endsBefore: new Date('2026-12-01T03:00:00Z') };
    const owner = { id: wallet.id.value, userId };
    expect(reader.list).toHaveBeenCalledWith({ wallet: owner, period, after: undefined, limit: 21 });
    expect(reader.totals).toHaveBeenCalledWith(owner, period);
    expect(result).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
      items: [],
      nextCursor: null,
      totals: { inCents: '150000', outCents: '2500' },
    });
  });

  it('without dates, the last 30 days', async () => {
    expect(await statement()).toMatchObject({ from: '2026-11-03', to: '2026-12-02' });
  });

  it('a full page and more: 20 items and a cursor at the last one shown', async () => {
    const all = entries(21, wallet.id.value);
    reader.list.mockResolvedValue(all);

    const result = await statement();

    expect(result.items).toHaveLength(20);
    expect(result.items[0]).toMatchObject({ type: 'DEPOSIT', direction: 'IN', reversible: true });
    expect(KeysetCursor.decode(result.nextCursor!)).toEqual({ createdAt: all[19]!.createdAt, id: all[19]!.id });
  });

  it('exactly a page: no next one', async () => {
    reader.list.mockResolvedValue(entries(20, wallet.id.value));
    expect((await statement()).nextCursor).toBeNull();
  });

  it('with a cursor, asks for what comes after it', async () => {
    const after = { createdAt: new Date('2026-11-20T10:00:00Z'), id: '5d6e7f80-91a2-4b3c-8d4e-5f6a7b8c9d0e' };
    await statement({ cursor: KeysetCursor.encode(after) });
    expect(reader.list).toHaveBeenCalledWith(expect.objectContaining({ after }));
  });

  it('refuses an invalid period or cursor before reading anything', async () => {
    await expect(statement({ from: '2026-12-02', to: '2026-12-01' })).rejects.toBeInstanceOf(InvalidValueException);
    await expect(statement({ cursor: 'garbage' })).rejects.toBeInstanceOf(InvalidValueException);
    expect(reader.list).not.toHaveBeenCalled();
  });

  it('empty parameters are the same as none', async () => {
    expect(await statement({ from: '', to: '', cursor: '' })).toMatchObject({ from: '2026-11-03', to: '2026-12-02' });
  });

  it('answers WALLET_NOT_FOUND while the wallet does not exist', async () => {
    const other = new GetStatementUseCase(new InMemoryWalletDb(), reader, { now: () => NOW });
    await expect(other.execute(new GetStatementRequest({ userId }))).rejects.toBeInstanceOf(WalletNotFoundException);
  });
});
