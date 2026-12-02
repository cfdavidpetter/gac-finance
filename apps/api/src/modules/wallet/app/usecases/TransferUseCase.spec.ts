import { BadRequestException, type Logger } from '@gac/core';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { InMemoryWalletDb } from '../../../../../test/fakes/wallet-db.js';
import type { Wallet } from '../../domain/aggregates/Wallet.js';
import {
  IdempotencyKeyReusedException,
  InsufficientBalanceException,
  SelfTransferException,
  WalletNotActiveException,
} from '../../domain/exceptions/index.js';
import { Money } from '../../domain/vo/Money.js';
import { InMemoryLedger } from '../../infra/ledger/in-memory/InMemoryLedger.js';
import { ProvisionWalletRequest, TransferRequest } from '../dtos/inputs.js';
import { LedgerRejectedException, RecipientNotFoundException, WalletNotFoundException } from '../exceptions/index.js';
import { INSUFFICIENT_FUNDS } from '../ports/Ledger.js';
import { OperationSettlement } from '../services/OperationSettlement.js';
import { ProvisionWalletUseCase } from './ProvisionWalletUseCase.js';
import { TransferUseCase } from './TransferUseCase.js';

const senderId = '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f';
const recipientId = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const NOW = new Date('2026-12-01T12:00:00Z');
const clock = { now: () => NOW };

describe('TransferUseCase', () => {
  let db: InMemoryWalletDb;
  let ledger: InMemoryLedger;
  let logger: Mocked<Logger>;
  let useCase: TransferUseCase;
  let sender: Wallet;
  let recipient: Wallet;

  const transfer = async (over: { amountCents?: string; idempotencyKey?: string; recipientId?: string; description?: string } = {}) =>
    useCase.execute(
      new TransferRequest({
        userId: senderId,
        idempotencyKey: over.idempotencyKey ?? 'key-00000001',
        recipientId: over.recipientId ?? recipientId,
        amountCents: over.amountCents ?? '2500',
        description: over.description,
      }),
    );
  const balanceOf = async (wallet: Wallet) => (await ledger.balanceOf(wallet.ledgerAccount, 'BRL')).cents;
  const storedOperations = () => [...db.operations.values()];

  async function provision(userId: string): Promise<Wallet> {
    await new ProvisionWalletUseCase(db, db, ledger, clock).execute(new ProvisionWalletRequest({ userId }));
    return (await db.findByUserId(userId))!;
  }

  beforeEach(async () => {
    db = new InMemoryWalletDb();
    ledger = new InMemoryLedger();
    logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    useCase = new TransferUseCase(db, db, ledger, new OperationSettlement(db, db, ledger, clock, logger), clock);
    sender = await provision(senderId);
    recipient = await provision(recipientId);
    ledger.setBalance(sender.ledgerAccount, Money.of(10_000));
  });

  it('moves the money and records the POSTED transfer with both wallets and the description', async () => {
    const result = await transfer({ description: 'Almoço' });

    expect(result).toEqual({
      id: expect.any(String),
      type: 'TRANSFER',
      status: 'POSTED',
      amountCents: '2500',
      currency: 'BRL',
      reversesOperationId: null,
      createdAt: NOW.toISOString(),
    });
    expect(await balanceOf(sender)).toBe(7_500n);
    expect(await balanceOf(recipient)).toBe(2_500n);
    expect(storedOperations()).toEqual([
      expect.objectContaining({
        id: result.id,
        type: 'TRANSFER',
        status: 'POSTED',
        source_wallet_id: sender.id.value,
        destination_wallet_id: recipient.id.value,
        initiated_by: senderId,
        description: 'Almoço',
      }),
    ]);
  });

  it('can send the whole balance', async () => {
    await transfer({ amountCents: '10000' });
    expect(await balanceOf(sender)).toBe(0n);
  });

  describe('balance', () => {
    it('refuses more than the balance without calling the ledger or recording anything', async () => {
      const error = await transfer({ amountCents: '10001' }).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(InsufficientBalanceException);
      expect((error as InsufficientBalanceException).shortfallCents).toBe(1n);
      expect(ledger.transactionCount).toBe(0);
      expect(storedOperations()).toEqual([]);
    });

    it('with a negative balance, says the debt plus the amount is missing', async () => {
      ledger.setBalance(sender.ledgerAccount, Money.of(-8_000));

      const error = await transfer({ amountCents: '5000' }).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(InsufficientBalanceException);
      expect((error as InsufficientBalanceException).shortfallCents).toBe(13_000n);
      expect(await balanceOf(sender)).toBe(-8_000n);
    });

    it('when the ledger refuses for lack of funds (another transfer got there first), the transfer FAILS with the same error', async () => {
      ledger.scriptPosts({ kind: 'rejected', code: INSUFFICIENT_FUNDS, message: 'insufficient funds' });

      await expect(transfer()).rejects.toBeInstanceOf(InsufficientBalanceException);
      expect(storedOperations()).toEqual([expect.objectContaining({ status: 'FAILED', failure_code: INSUFFICIENT_FUNDS })]);

      // Retrying the same request answers the same, without posting again.
      await expect(transfer()).rejects.toBeInstanceOf(InsufficientBalanceException);
      expect(ledger.transactionCount).toBe(0);
    });
  });

  describe('idempotency', () => {
    it('a retry with the same key returns the same transfer and moves the money once', async () => {
      const first = await transfer();
      const second = await transfer();

      expect(second).toEqual(first);
      expect(await balanceOf(sender)).toBe(7_500n);
      expect(ledger.transactionCount).toBe(1);
    });

    it.each([
      ['another amount', { amountCents: '3000' }],
      ['another recipient', { recipientId: '9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b' }],
      ['another description', { description: 'Outra coisa' }],
    ])('refuses the same key with %s', async (_, change) => {
      await transfer();
      await expect(transfer(change)).rejects.toBeInstanceOf(IdempotencyKeyReusedException);
      expect(ledger.transactionCount).toBe(1);
    });

    it('an ambiguous ledger answer stays PENDING; the retry settles it without moving the money twice', async () => {
      ledger.scriptPosts('apply-then-unknown');

      const pending = await transfer();
      expect(pending.status).toBe('PENDING');
      expect(logger.warn).toHaveBeenCalled();

      const settled = await transfer();
      expect(settled).toMatchObject({ id: pending.id, status: 'POSTED' });
      expect(await balanceOf(recipient)).toBe(2_500n);
      expect(ledger.transactionCount).toBe(1);
    });
  });

  describe('who can receive', () => {
    it('refuses sending to yourself before anything else', async () => {
      await expect(transfer({ recipientId: senderId })).rejects.toBeInstanceOf(SelfTransferException);
      expect(storedOperations()).toEqual([]);
    });

    it('refuses a recipient without a wallet', async () => {
      await expect(transfer({ recipientId: '9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b' })).rejects.toBeInstanceOf(RecipientNotFoundException);
    });

    it('refuses a recipient whose wallet is still being created', async () => {
      const late = '9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b';
      ledger.unavailable = true;
      await new ProvisionWalletUseCase(db, db, ledger, clock).execute(new ProvisionWalletRequest({ userId: late })).catch(() => undefined);
      ledger.unavailable = false;

      await expect(transfer({ recipientId: late })).rejects.toBeInstanceOf(WalletNotActiveException);
    });

    it('answers WALLET_NOT_FOUND when the sender has no wallet yet', async () => {
      const stranger = new TransferUseCase(new InMemoryWalletDb(), db, ledger, new OperationSettlement(db, db, ledger, clock, logger), clock);
      await expect(
        stranger.execute(new TransferRequest({ userId: senderId, idempotencyKey: 'key-00000001', recipientId, amountCents: '100' })),
      ).rejects.toBeInstanceOf(WalletNotFoundException);
    });
  });

  it('any other ledger refusal is LEDGER_REJECTED', async () => {
    ledger.scriptPosts({ kind: 'rejected', code: 'VALIDATION', message: 'bad posting' });
    await expect(transfer()).rejects.toBeInstanceOf(LedgerRejectedException);
  });

  it.each([
    ['a description over 140 characters', { description: 'a'.repeat(141) }],
    ['an amount that is not integer cents', { amountCents: '10.50' }],
    ['a recipient that is not an id', { recipientId: 'maria@gac.dev' }],
  ])('refuses %s as a bad request', async (_, input) => {
    await expect(transfer(input)).rejects.toBeInstanceOf(BadRequestException);
  });
});
