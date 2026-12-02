import { InvalidValueException, type Logger } from '@gac/core';
import type { OperationResponse } from '@gac/contracts';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { InMemoryWalletDb } from '../../../../../test/fakes/wallet-db.js';
import type { Wallet } from '../../domain/aggregates/Wallet.js';
import {
  IdempotencyKeyReusedException,
  OperationAlreadyReversedException,
  OperationNotReversibleException,
} from '../../domain/exceptions/index.js';
import { InMemoryLedger } from '../../infra/ledger/in-memory/InMemoryLedger.js';
import {
  DepositRequest,
  OperatorReverseOperationRequest,
  ProvisionWalletRequest,
  ReverseOperationRequest,
  TransferRequest,
} from '../dtos/inputs.js';
import { OperationNotFoundException } from '../exceptions/index.js';
import { OperationSettlement } from '../services/OperationSettlement.js';
import { DepositUseCase } from './DepositUseCase.js';
import { OperatorReverseOperationUseCase } from './OperatorReverseOperationUseCase.js';
import { ProvisionWalletUseCase } from './ProvisionWalletUseCase.js';
import { ReverseOperationUseCase } from './ReverseOperationUseCase.js';
import { TransferUseCase } from './TransferUseCase.js';

const operatorId = '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e';
const senderId = '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f';
const recipientId = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const thirdId = '6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d';
const NOW = new Date('2026-12-01T12:00:00Z');
const clock = { now: () => NOW };

describe('OperatorReverseOperationUseCase', () => {
  let db: InMemoryWalletDb;
  let ledger: InMemoryLedger;
  let logger: Mocked<Logger>;
  let settlement: OperationSettlement;
  let useCase: OperatorReverseOperationUseCase;
  let sender: Wallet;
  let recipient: Wallet;
  let keys = 0;

  const key = () => `key-${String(++keys).padStart(8, '0')}`;
  const balanceOf = async (wallet: Wallet) => (await ledger.balanceOf(wallet.ledgerAccount, 'BRL')).cents;
  const reverse = (operationId: string, over: { reason?: string; idempotencyKey?: string } = {}) =>
    useCase.execute(
      new OperatorReverseOperationRequest({
        userId: operatorId,
        idempotencyKey: over.idempotencyKey ?? key(),
        operationId,
        reason: over.reason ?? 'Duplicated by a client bug',
      }),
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
    useCase = new OperatorReverseOperationUseCase(db, settlement, clock);
    sender = await provision(senderId);
    recipient = await provision(recipientId);
    await provision(thirdId);
    await deposit(senderId, '10000');
  });

  it('gives back a transfer the recipient already spent, leaving the recipient negative', async () => {
    const sent = await transfer(senderId, recipientId, '2500');
    await transfer(recipientId, thirdId, '2000');

    const result = await reverse(sent.id, { reason: '  Fraud reported by the sender  ' });

    expect(result).toMatchObject({ type: 'REVERSAL', status: 'POSTED', amountCents: '2500', reversesOperationId: sent.id });
    expect(await balanceOf(sender)).toBe(10_000n);
    expect(await balanceOf(recipient)).toBe(-2_000n);
    expect(db.operations.get(result.id)).toMatchObject({
      initiated_by: operatorId,
      forced: true,
      description: 'Fraud reported by the sender',
    });
  });

  it('a wallet left negative cannot send until a deposit covers it', async () => {
    const sent = await transfer(senderId, recipientId, '2500');
    await transfer(recipientId, thirdId, '2500');
    await reverse(sent.id);

    await expect(transfer(recipientId, thirdId, '1')).rejects.toThrow('Insufficient balance');
    await deposit(recipientId, '3000');
    expect(await balanceOf(recipient)).toBe(500n);
  });

  it('gives back a deposit already used', async () => {
    const made = await deposit(senderId, '3000');
    await transfer(senderId, recipientId, '13000');

    await reverse(made.id);

    expect(await balanceOf(sender)).toBe(-3_000n);
  });

  it('may reverse an operation made by someone else, but not one that is already reversed', async () => {
    const sent = await transfer(senderId, recipientId, '2500');
    await new ReverseOperationUseCase(db, db, ledger, settlement, clock).execute(
      new ReverseOperationRequest({ userId: senderId, idempotencyKey: key(), operationId: sent.id }),
    );
    await expect(reverse(sent.id)).rejects.toBeInstanceOf(OperationAlreadyReversedException);
  });

  it('needs a reason between 3 and 140 characters', async () => {
    const sent = await transfer(senderId, recipientId, '2500');
    await expect(reverse(sent.id, { reason: '  ab ' })).rejects.toBeInstanceOf(InvalidValueException);
    await expect(reverse(sent.id, { reason: 'a'.repeat(141) })).rejects.toBeInstanceOf(InvalidValueException);
    expect((await reverse(sent.id, { reason: 'a'.repeat(140) })).status).toBe('POSTED');
  });

  it('cannot reverse a reversal, nor an unknown operation', async () => {
    const sent = await transfer(senderId, recipientId, '2500');
    const reversal = await reverse(sent.id);
    await expect(reverse(reversal.id)).rejects.toBeInstanceOf(OperationNotReversibleException);
    await expect(reverse('0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e')).rejects.toBeInstanceOf(OperationNotFoundException);
  });

  it('the same key returns the same reversal; with another reason it is refused', async () => {
    const sent = await transfer(senderId, recipientId, '2500');
    const first = await reverse(sent.id, { idempotencyKey: 'operator-key-1' });
    expect(await reverse(sent.id, { idempotencyKey: 'operator-key-1' })).toEqual(first);
    await expect(reverse(sent.id, { idempotencyKey: 'operator-key-1', reason: 'Another reason' })).rejects.toBeInstanceOf(
      IdempotencyKeyReusedException,
    );
    expect(await balanceOf(sender)).toBe(10_000n);
  });
});
