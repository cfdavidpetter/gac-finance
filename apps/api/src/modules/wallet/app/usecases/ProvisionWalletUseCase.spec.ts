import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryWalletDb } from '../../../../../test/fakes/wallet-db.js';
import { Wallet } from '../../domain/aggregates/Wallet.js';
import { WalletPersistenceMapper } from '../../infra/database/WalletPersistenceMapper.js';
import { InMemoryLedger } from '../../infra/ledger/in-memory/InMemoryLedger.js';
import { ProvisionWalletRequest } from '../dtos/inputs.js';
import { LedgerUnavailableException } from '../exceptions/index.js';
import { ProvisionWalletUseCase } from './ProvisionWalletUseCase.js';

const userId = '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f';
const NOW = new Date('2026-12-01T12:00:00Z');

describe('ProvisionWalletUseCase', () => {
  let db: InMemoryWalletDb;
  let ledger: InMemoryLedger;
  let useCase: ProvisionWalletUseCase;
  const provision = () => useCase.execute(new ProvisionWalletRequest({ userId }));

  beforeEach(() => {
    db = new InMemoryWalletDb();
    ledger = new InMemoryLedger();
    useCase = new ProvisionWalletUseCase(db, db, ledger, { now: () => NOW });
  });

  it('creates the wallet, its ledger account, and activates it', async () => {
    await provision();

    const wallet = await db.findByUserId(userId);
    expect(wallet?.status).toBe('ACTIVE');
    expect(ledger.metadataOf(wallet!.ledgerAccount)).toEqual({ walletId: wallet!.id.value, userId });
  });

  it('is idempotent: running again keeps a single active wallet', async () => {
    await provision();
    await provision();
    expect(db.wallets.size).toBe(1);
    expect((await db.findByUserId(userId))?.status).toBe('ACTIVE');
  });

  it('keeps the wallet PROVISIONING when the ledger is down, and finishes on the next run', async () => {
    ledger.unavailable = true;
    await expect(provision()).rejects.toBeInstanceOf(LedgerUnavailableException);
    expect((await db.findByUserId(userId))?.status).toBe('PROVISIONING');

    ledger.unavailable = false;
    await provision();
    expect(db.wallets.size).toBe(1);
    expect((await db.findByUserId(userId))?.status).toBe('ACTIVE');
  });

  it('follows the wallet a concurrent run created first', async () => {
    // Another delivery of the same event inserts its wallet between our read and our insert.
    db.beforeNextCommit = () => {
      const other = Wallet.open({ userId, now: NOW });
      db.wallets.set(other.id.value, { ...WalletPersistenceMapper.toRow(other), version: 0 });
    };

    await provision();

    expect(db.wallets.size).toBe(1);
    expect((await db.findByUserId(userId))?.status).toBe('ACTIVE');
  });

  it('rejects an invalid user id before any side effect', () => {
    expect(() => new ProvisionWalletRequest({ userId: 'nope' })).toThrow();
  });
});
