import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InMemoryWalletDb } from '../../../../../test/fakes/wallet-db.js';
import { Wallet } from '../../domain/aggregates/Wallet.js';
import { ExportStatementRequest } from '../dtos/inputs.js';
import type { ActivityEntry } from '../ports/ActivityReader.js';
import { ExportStatementUseCase } from './ExportStatementUseCase.js';

const userId = '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f';
const NOW = new Date('2026-12-02T15:00:00Z');

function entries(count: number, walletId: string, offset = 0): ActivityEntry[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(offset + i).padStart(12, '0')}`,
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
    createdAt: new Date(NOW.getTime() - (offset + i) * 1000),
  }));
}

describe('ExportStatementUseCase', () => {
  let db: InMemoryWalletDb;
  let wallet: Wallet;
  const reader = { list: vi.fn(), totals: vi.fn() };
  const exportCsv = (input: { from?: string; to?: string } = {}) =>
    new ExportStatementUseCase(db, reader, { now: () => NOW }).execute(new ExportStatementRequest({ userId, ...input }));

  beforeEach(async () => {
    db = new InMemoryWalletDb();
    wallet = Wallet.open({ userId, now: NOW });
    await db.run(async (scope) => scope.registerNew(wallet));
    reader.list.mockReset();
  });

  it('names the file after the period and writes every operation', async () => {
    reader.list.mockResolvedValueOnce(entries(2, wallet.id.value));

    const file = await exportCsv({ from: '2026-11-01', to: '2026-11-30' });

    expect(file.filename).toBe('extrato-2026-11-01-a-2026-11-30.csv');
    expect(file.content.trimEnd().split('\r\n')).toHaveLength(3);
  });

  it('reads the whole period in chunks, each after the last one read', async () => {
    const first = entries(500, wallet.id.value);
    reader.list.mockResolvedValueOnce(first).mockResolvedValueOnce(entries(3, wallet.id.value, 500));

    const file = await exportCsv();

    expect(reader.list).toHaveBeenCalledTimes(2);
    expect(reader.list.mock.calls[0]![0]).toMatchObject({ after: undefined, limit: 500 });
    expect(reader.list.mock.calls[1]![0]).toMatchObject({ after: { createdAt: first[499]!.createdAt, id: first[499]!.id } });
    expect(file.content.trimEnd().split('\r\n')).toHaveLength(504);
  });

  it('a period with nothing is a file with only the header', async () => {
    reader.list.mockResolvedValueOnce([]);
    expect((await exportCsv()).content.trimEnd().split('\r\n')).toHaveLength(1);
  });
});
