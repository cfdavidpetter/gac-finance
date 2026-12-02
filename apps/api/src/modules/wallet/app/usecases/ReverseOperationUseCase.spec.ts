import { BadRequestException, type Logger } from '@gac/core';
import type { OperationResponse } from '@gac/contracts';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { InMemoryWalletDb } from '../../../../../test/fakes/wallet-db.js';
import type { Wallet } from '../../domain/aggregates/Wallet.js';
import {
  IdempotencyKeyReusedException,
  OperationAlreadyReversedException,
  OperationNotReversibleException,
  ReversalNotCoveredException,
  WalletNotActiveException,
} from '../../domain/exceptions/index.js';
import { InMemoryLedger } from '../../infra/ledger/in-memory/InMemoryLedger.js';
import { DepositRequest, ProvisionWalletRequest, ReverseOperationRequest, TransferRequest } from '../dtos/inputs.js';
import { OperationNotFoundException } from '../exceptions/index.js';
import { INSUFFICIENT_FUNDS } from '../ports/Ledger.js';
import { OperationSettlement } from '../services/OperationSettlement.js';
import { DepositUseCase } from './DepositUseCase.js';
import { ProvisionWalletUseCase } from './ProvisionWalletUseCase.js';
import { ReverseOperationUseCase } from './ReverseOperationUseCase.js';
import { TransferUseCase } from './TransferUseCase.js';

const senderId = '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f';
const recipientId = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const thirdId = '6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d';
const NOW = new Date('2026-12-01T12:00:00Z');
const clock = { now: () => NOW };

describe('ReverseOperationUseCase', () => {
  let db: InMemoryWalletDb;
  let ledger: InMemoryLedger;
  let logger: Mocked<Logger>;
  let settlement: OperationSettlement;
  let useCase: ReverseOperationUseCase;
  let sender: Wallet;
  let recipient: Wallet;
  let keys = 0;

  const key = () => `key-${String(++keys).padStart(8, '0')}`;
  const balanceOf = async (wallet: Wallet) => (await ledger.balanceOf(wallet.ledgerAccount, 'BRL')).cents;
  const reverse = (operationId: string, over: { userId?: string; idempotencyKey?: string } = {}) =>
    useCase.execute(
      new ReverseOperationRequest({ userId: over.userId ?? senderId, idempotencyKey: over.idempotencyKey ?? key(), operationId }),
    );
  const deposit = (userId: string, amountCents: string): Promise<OperationResponse> =>
    new DepositUseCase(db, db, settlement, clock).execute(new DepositRequest({ userId, idempotencyKey: key(), amountCents }));
  const transfer = (userId: string, to: string, amountCents: string): Promise<OperationResponse> =>
    new TransferUseCase(db, db, ledger, settlement, clock).execute(
      new TransferRequest({ userId, idempotencyKey: key(), recipientId: to, amountCents }),
    );

  async function provision(userId: string): Promise<Wallet> {
    await new ProvisionWalletUseCase(db, db, ledger, clock).execute(new ProvisionWalletRequest({ userId }));
    return (await db.findByUserId(userId))!;
  }

  beforeEach(async () => {
    db = new InMemoryWalletDb();
    ledger = new InMemoryLedger();
    logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    settlement = new OperationSettlement(db, db, ledger, clock, logger);
    useCase = new ReverseOperationUseCase(db, db, ledger, settlement, clock);
    sender = await provision(senderId);
    recipient = await provision(recipientId);
    await provision(thirdId);
    await deposit(senderId, '10000');
  });

  describe('a transfer', () => {
    it('gives the money back to the sender and records a POSTED reversal pointing to it', async () => {
      const sent = await transfer(senderId, recipientId, '2500');

      const result = await reverse(sent.id);

      expect(result).toEqual({
        id: expect.any(String),
        type: 'REVERSAL',
        status: 'POSTED',
        amountCents: '2500',
        currency: 'BRL',
        reversesOperationId: sent.id,
        createdAt: NOW.toISOString(),
      });
      expect(await balanceOf(sender)).toBe(10_000n);
      expect(await balanceOf(recipient)).toBe(0n);
      const stored = db.operations.get(result.id)!;
      expect(stored).toMatchObject({
        source_wallet_id: recipient.id.value,
        destination_wallet_id: sender.id.value,
        initiated_by: senderId,
        reverses_operation_id: sent.id,
        forced: false,
        ledger_transaction_id: expect.any(String),
      });
      // The original is left as it was: it happened.
      expect(db.operations.get(sent.id)).toMatchObject({ status: 'POSTED', type: 'TRANSFER' });
    });

    it('can be reversed at any time while the recipient still has the money', async () => {
      const sent = await transfer(senderId, recipientId, '2500');
      clock.now = () => new Date('2027-12-01T12:00:00Z');
      try {
        expect((await reverse(sent.id)).status).toBe('POSTED');
      } finally {
        clock.now = () => NOW;
      }
    });

    it('is refused when the recipient already spent part of it, without calling the ledger or recording anything', async () => {
      const sent = await transfer(senderId, recipientId, '2500');
      await transfer(recipientId, thirdId, '1000');
      const before = ledger.transactionCount;

      await expect(reverse(sent.id)).rejects.toBeInstanceOf(ReversalNotCoveredException);

      expect(ledger.transactionCount).toBe(before);
      expect([...db.operations.values()].filter((o) => o.type === 'REVERSAL')).toHaveLength(0);
      expect(await balanceOf(recipient)).toBe(1_500n);
    });

    it('when the recipient spends it at the same moment, the ledger refuses and the reversal FAILS with the same error', async () => {
      const sent = await transfer(senderId, recipientId, '2500');
      ledger.scriptPosts({ kind: 'rejected', code: INSUFFICIENT_FUNDS, message: 'insufficient funds' });

      await expect(reverse(sent.id)).rejects.toBeInstanceOf(ReversalNotCoveredException);

      const failed = [...db.operations.values()].find((o) => o.type === 'REVERSAL');
      expect(failed).toMatchObject({ status: 'FAILED', failure_code: INSUFFICIENT_FUNDS });
      // A FAILED reversal moved nothing: it can be asked again.
      expect((await reverse(sent.id)).status).toBe('POSTED');
    });

    it('only the sender may reverse it: for anyone else it does not exist', async () => {
      const sent = await transfer(senderId, recipientId, '2500');
      await expect(reverse(sent.id, { userId: recipientId })).rejects.toBeInstanceOf(OperationNotFoundException);
      await expect(reverse(sent.id, { userId: thirdId })).rejects.toBeInstanceOf(OperationNotFoundException);
    });

    it('needs both wallets active', async () => {
      const sent = await transfer(senderId, recipientId, '2500');
      db.wallets.get(recipient.id.value)!.status = 'BLOCKED';

      await expect(reverse(sent.id)).rejects.toBeInstanceOf(WalletNotActiveException);
    });
  });

  describe('a deposit', () => {
    it('takes the money back out of the wallet', async () => {
      const made = await deposit(senderId, '3000');

      const result = await reverse(made.id);

      expect(result).toMatchObject({ type: 'REVERSAL', status: 'POSTED', amountCents: '3000', reversesOperationId: made.id });
      expect(await balanceOf(sender)).toBe(10_000n);
      expect(db.operations.get(result.id)).toMatchObject({ source_wallet_id: sender.id.value, destination_wallet_id: null });
    });

    it('is refused when the money was already used', async () => {
      const made = await deposit(senderId, '3000');
      await transfer(senderId, recipientId, '12000');

      await expect(reverse(made.id)).rejects.toBeInstanceOf(ReversalNotCoveredException);
      expect(await balanceOf(sender)).toBe(1_000n);
    });
  });

  describe('what cannot be reversed', () => {
    it('an operation reversed before', async () => {
      const sent = await transfer(senderId, recipientId, '2500');
      await reverse(sent.id);
      await expect(reverse(sent.id)).rejects.toBeInstanceOf(OperationAlreadyReversedException);
    });

    it('a reversal', async () => {
      const sent = await transfer(senderId, recipientId, '2500');
      const reversal = await reverse(sent.id);
      await expect(reverse(reversal.id)).rejects.toBeInstanceOf(OperationNotReversibleException);
    });

    it('a FAILED transfer: no money moved', async () => {
      ledger.scriptPosts({ kind: 'rejected', code: 'SOMETHING', message: 'no' });
      await expect(transfer(senderId, recipientId, '2500')).rejects.toThrow();
      const failed = [...db.operations.values()].find((o) => o.type === 'TRANSFER')!;
      await expect(reverse(failed.id)).rejects.toBeInstanceOf(OperationNotReversibleException);
    });

    it('a PENDING transfer: it has to settle first', async () => {
      ledger.scriptPosts({ kind: 'unknown', reason: 'timeout' });
      const pending = await transfer(senderId, recipientId, '2500');
      expect(pending.status).toBe('PENDING');
      await expect(reverse(pending.id)).rejects.toBeInstanceOf(OperationNotReversibleException);
    });

    it('an unknown operation', async () => {
      await expect(reverse('0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e')).rejects.toBeInstanceOf(OperationNotFoundException);
    });

    it('an id that is not a uuid is a validation error', async () => {
      expect(() => reverse('not-a-uuid')).toThrow(BadRequestException);
    });
  });

  describe('idempotency', () => {
    it('the same key returns the same reversal and gives the money back once', async () => {
      const sent = await transfer(senderId, recipientId, '2500');
      const first = await reverse(sent.id, { idempotencyKey: 'reverse-key-1' });
      const again = await reverse(sent.id, { idempotencyKey: 'reverse-key-1' });

      expect(again).toEqual(first);
      expect(await balanceOf(sender)).toBe(10_000n);
      expect(await balanceOf(recipient)).toBe(0n);
    });

    it('the same key for another operation is refused', async () => {
      const a = await transfer(senderId, recipientId, '1000');
      const b = await transfer(senderId, recipientId, '1000');
      await reverse(a.id, { idempotencyKey: 'reverse-key-1' });
      await expect(reverse(b.id, { idempotencyKey: 'reverse-key-1' })).rejects.toBeInstanceOf(IdempotencyKeyReusedException);
    });

    it('an ambiguous ledger answer stays PENDING; the retry settles it without giving the money back twice', async () => {
      const sent = await transfer(senderId, recipientId, '2500');
      ledger.scriptPosts('apply-then-unknown');

      const first = await reverse(sent.id, { idempotencyKey: 'reverse-key-1' });
      expect(first.status).toBe('PENDING');
      // While it is pending, nobody can start another reversal of the same transfer.
      await expect(reverse(sent.id)).rejects.toBeInstanceOf(OperationAlreadyReversedException);

      const retry = await reverse(sent.id, { idempotencyKey: 'reverse-key-1' });
      expect(retry).toMatchObject({ id: first.id, status: 'POSTED' });
      expect(await balanceOf(sender)).toBe(10_000n);
      expect(await balanceOf(recipient)).toBe(0n);
    });

    it('two reversals racing: the database lets only one through', async () => {
      const sent = await transfer(senderId, recipientId, '2500');
      // The other request passed the "already reversed?" check at the same time, and commits first.
      db.beforeNextCommit = () => {
        db.operations.set('0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f', {
          ...db.operations.get(sent.id)!,
          id: '0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f',
          type: 'REVERSAL',
          status: 'PENDING',
          idempotency_key: 'other-request-key',
          reverses_operation_id: sent.id,
        });
      };
      await expect(reverse(sent.id)).rejects.toBeInstanceOf(OperationAlreadyReversedException);
    });
  });
});
