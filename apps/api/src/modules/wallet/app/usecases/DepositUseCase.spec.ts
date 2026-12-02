import { BadRequestException, type Logger } from '@gac/core';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { InMemoryWalletDb } from '../../../../../test/fakes/wallet-db.js';
import type { Wallet } from '../../domain/aggregates/Wallet.js';
import { IdempotencyKeyReusedException, InvalidAmountException, WalletNotActiveException } from '../../domain/exceptions/index.js';
import { InMemoryLedger } from '../../infra/ledger/in-memory/InMemoryLedger.js';
import { DepositRequest, ProvisionWalletRequest } from '../dtos/inputs.js';
import { LedgerRejectedException, WalletNotFoundException } from '../exceptions/index.js';
import { OperationSettlement } from '../services/OperationSettlement.js';
import { DepositUseCase } from './DepositUseCase.js';
import { ProvisionWalletUseCase } from './ProvisionWalletUseCase.js';

const userId = '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f';
const NOW = new Date('2026-12-01T12:00:00Z');
const clock = { now: () => NOW };

describe('DepositUseCase', () => {
  let db: InMemoryWalletDb;
  let ledger: InMemoryLedger;
  let logger: Mocked<Logger>;
  let useCase: DepositUseCase;
  let wallet: Wallet;

  const deposit = (amountCents = '10000', idempotencyKey = 'key-00000001') =>
    useCase.execute(new DepositRequest({ userId, idempotencyKey, amountCents }));
  const balance = async () => (await ledger.balanceOf(wallet.ledgerAccount, 'BRL')).cents;
  const storedOperation = () => [...db.operations.values()][0];

  beforeEach(async () => {
    db = new InMemoryWalletDb();
    ledger = new InMemoryLedger();
    logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    useCase = new DepositUseCase(db, db, new OperationSettlement(db, db, ledger, clock, logger), clock);
    await new ProvisionWalletUseCase(db, db, ledger, clock).execute(new ProvisionWalletRequest({ userId }));
    wallet = (await db.findByUserId(userId))!;
  });

  it('credits the wallet and records the POSTED operation with the ledger transaction', async () => {
    const result = await deposit('10050');

    expect(result).toEqual({
      id: expect.any(String),
      type: 'DEPOSIT',
      status: 'POSTED',
      amountCents: '10050',
      currency: 'BRL',
      reversesOperationId: null,
      createdAt: NOW.toISOString(),
    });
    expect(await balance()).toBe(10_050n);
    expect(storedOperation()).toMatchObject({ id: result.id, status: 'POSTED', ledger_transaction_id: '0', destination_wallet_id: wallet.id.value, source_wallet_id: null });
  });

  it('a retry with the same key returns the same operation and moves the money once', async () => {
    const first = await deposit();
    const second = await deposit();

    expect(second).toEqual(first);
    expect(await balance()).toBe(10_000n);
    expect(ledger.transactionCount).toBe(1);
  });

  it('different keys are different deposits, even with the same amount', async () => {
    await deposit('10000', 'key-00000001');
    await deposit('10000', 'key-00000002');
    expect(await balance()).toBe(20_000n);
  });

  it('refuses the same key with another amount', async () => {
    await deposit('10000');
    await expect(deposit('20000')).rejects.toBeInstanceOf(IdempotencyKeyReusedException);
    expect(await balance()).toBe(10_000n);
  });

  describe('ambiguous ledger answer', () => {
    it('leaves the operation PENDING when the ledger did not post it', async () => {
      ledger.scriptPosts({ kind: 'unknown', reason: 'timeout' });

      const result = await deposit();

      expect(result.status).toBe('PENDING');
      expect(storedOperation()?.status).toBe('PENDING');
      expect(await balance()).toBe(0n);
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('PENDING'), expect.objectContaining({ reason: 'timeout' }));
    });

    it('a retry posts it and settles it', async () => {
      ledger.scriptPosts({ kind: 'unknown', reason: 'timeout' });
      const pending = await deposit();

      const settled = await deposit();

      expect(settled).toMatchObject({ id: pending.id, status: 'POSTED' });
      expect(await balance()).toBe(10_000n);
    });

    it('a retry after the ledger had applied it settles without moving the money again', async () => {
      ledger.scriptPosts('apply-then-unknown');
      const pending = await deposit();
      expect(pending.status).toBe('PENDING');
      expect(await balance()).toBe(10_000n);

      const settled = await deposit();

      expect(settled).toMatchObject({ id: pending.id, status: 'POSTED' });
      expect(await balance()).toBe(10_000n);
      expect(ledger.transactionCount).toBe(1);
    });
  });

  it('records FAILED and answers LEDGER_REJECTED when the ledger refuses; a retry answers the same', async () => {
    ledger.scriptPosts({ kind: 'rejected', code: 'VALIDATION', message: 'bad posting' });

    await expect(deposit()).rejects.toBeInstanceOf(LedgerRejectedException);
    expect(storedOperation()).toMatchObject({ status: 'FAILED', failure_code: 'VALIDATION', failure_message: 'bad posting' });

    await expect(deposit()).rejects.toBeInstanceOf(LedgerRejectedException);
    expect(ledger.transactionCount).toBe(0);
  });

  it('a request that lost the race for the key follows the winner', async () => {
    const winner = await deposit();
    // Simulate the loser: it read "no operation" before the winner committed.
    const loserDb = Object.create(db) as InMemoryWalletDb;
    loserDb.findByIdempotencyKey = vi.fn().mockResolvedValueOnce(null).mockImplementation((...args: [string, string]) => db.findByIdempotencyKey(...args));
    const loser = new DepositUseCase(db, loserDb, new OperationSettlement(db, db, ledger, clock, logger), clock);

    const result = await loser.execute(new DepositRequest({ userId, idempotencyKey: 'key-00000001', amountCents: '10000' }));

    expect(result).toEqual(winner);
    expect(db.operations.size).toBe(1);
    expect(await balance()).toBe(10_000n);
  });

  it('a concurrent retry that settled first wins: the other answers with what was recorded', async () => {
    ledger.scriptPosts({ kind: 'unknown', reason: 'timeout' });
    const pending = await deposit();
    // While this retry talks to the ledger, another retry settles the same operation.
    db.beforeNextCommit = () => {
      const row = db.operations.get(pending.id)!;
      db.operations.set(pending.id, { ...row, status: 'POSTED', ledger_transaction_id: '0', version: row.version + 1 });
    };

    const result = await deposit();

    expect(result).toMatchObject({ id: pending.id, status: 'POSTED' });
    expect(ledger.transactionCount).toBe(1);
  });

  it('answers WALLET_NOT_FOUND for a user without wallet', async () => {
    const other = new DepositRequest({ userId: '11111111-2222-4333-8444-555555555555', idempotencyKey: 'key-00000001', amountCents: '100' });
    await expect(useCase.execute(other)).rejects.toBeInstanceOf(WalletNotFoundException);
  });

  it('refuses an amount out of range and a wallet not active, recording nothing', async () => {
    await expect(deposit('99')).rejects.toBeInstanceOf(InvalidAmountException);

    const row = db.wallets.get(wallet.id.value)!;
    db.wallets.set(wallet.id.value, { ...row, status: 'BLOCKED' });
    await expect(deposit()).rejects.toBeInstanceOf(WalletNotActiveException);
    expect(db.operations.size).toBe(0);
  });

  it.each([
    ['missing key', { idempotencyKey: undefined }],
    ['short key', { idempotencyKey: 'abc' }],
    ['decimal amount', { amountCents: '100.50' }],
    ['numeric amount', { amountCents: 10000 }],
    ['negative amount', { amountCents: '-100' }],
  ])('rejects %s before any side effect', (_, override) => {
    expect(() => new DepositRequest({ userId, idempotencyKey: 'key-00000001', amountCents: '100', ...override })).toThrow(BadRequestException);
  });
});
