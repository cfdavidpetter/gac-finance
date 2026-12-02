import { InvalidValueException } from '@gac/core';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  IdempotencyKeyReusedException,
  InsufficientBalanceException,
  InvalidAmountException,
  OperationNotReversibleException,
  ReversalNotCoveredException,
  WalletNotActiveException,
} from '../exceptions/index.js';
import { IdempotencyKey } from '../vo/IdempotencyKey.js';
import { Money } from '../vo/Money.js';
import { RequestHash } from '../vo/RequestHash.js';
import { Operation } from './Operation.js';
import { Wallet } from './Wallet.js';

const userId = '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f';
const NOW = new Date('2026-12-01T12:00:00Z');
const LATER = new Date('2026-12-01T12:00:01Z');
const hash = RequestHash.of({ type: 'DEPOSIT', amountCents: '10000' });

function activeWallet(): Wallet {
  const wallet = Wallet.open({ userId, now: NOW });
  wallet.activate(NOW);
  return wallet;
}

function deposit(wallet: Wallet, cents: number | string = 10_000): Operation {
  return Operation.requestDeposit({
    wallet,
    amount: Money.of(cents),
    initiatedBy: userId,
    idempotencyKey: new IdempotencyKey('key-12345678'),
    requestHash: hash,
    now: NOW,
  });
}

describe('Operation (deposit)', () => {
  let wallet: Wallet;

  beforeEach(() => {
    wallet = activeWallet();
  });

  it('starts PENDING, pointing at the wallet, with a ledger reference unique to it', () => {
    const op = deposit(wallet);
    expect(op.type).toBe('DEPOSIT');
    expect(op.status).toBe('PENDING');
    expect(op.destinationWalletId).toBe(wallet.id.value);
    expect(op.sourceWalletId).toBeNull();
    expect(op.description).toBeNull();
    expect(op.amount.cents).toBe(10_000n);
    expect(op.ledgerReference).toBe(`op:${op.id.value}`);
    expect(op.ledgerTransactionId).toBeNull();
  });

  it.each([
    ['R$ 1,00 (minimum)', 100],
    ['R$ 50.000,00 (maximum)', 5_000_000],
  ])('accepts %s', (_, cents) => {
    expect(deposit(wallet, cents).amount.cents).toBe(BigInt(cents));
  });

  it.each([
    ['zero', 0],
    ['below the minimum', 99],
    ['above the maximum', 5_000_001],
    ['negative', -100],
  ])('refuses %s', (_, cents) => {
    expect(() => deposit(wallet, cents)).toThrow(InvalidAmountException);
  });

  it('refuses a wallet that is not active', () => {
    expect(() => deposit(Wallet.open({ userId, now: NOW }))).toThrow(WalletNotActiveException);
  });

  it('PENDING -> POSTED keeps the ledger transaction id', () => {
    const op = deposit(wallet);
    op.markPosted('42', LATER);
    expect(op.status).toBe('POSTED');
    expect(op.ledgerTransactionId).toBe('42');
    expect(op.updatedAt).toBe(LATER);
  });

  it('PENDING -> FAILED keeps the reason', () => {
    const op = deposit(wallet);
    op.markFailed('INSUFFICIENT_FUNDS', 'no money', LATER);
    expect(op.status).toBe('FAILED');
    expect(op.failure).toEqual({ code: 'INSUFFICIENT_FUNDS', message: 'no money' });
  });

  it.each([
    ['POSTED', (op: Operation) => op.markPosted('1', LATER)],
    ['FAILED', (op: Operation) => op.markFailed('X', 'x', LATER)],
  ])('a %s operation is final', (_, settle) => {
    const op = deposit(wallet);
    settle(op);
    expect(() => op.markPosted('2', LATER)).toThrow(InvalidValueException);
    expect(() => op.markFailed('Y', 'y', LATER)).toThrow(InvalidValueException);
  });

  it('accepts a retry of the same request and refuses the same key with another body', () => {
    const op = deposit(wallet);
    expect(() => op.assertSameRequest(RequestHash.of({ type: 'DEPOSIT', amountCents: '10000' }))).not.toThrow();
    expect(() => op.assertSameRequest(RequestHash.of({ type: 'DEPOSIT', amountCents: '20000' }))).toThrow(IdempotencyKeyReusedException);
  });

  it('refuses to restore an unknown status', () => {
    const op = deposit(wallet);
    const base = {
      id: op.id.value,
      type: 'DEPOSIT',
      amountCents: '100',
      currency: 'BRL',
      sourceWalletId: null,
      destinationWalletId: wallet.id.value,
      reversesOperationId: null,
      forced: false,
      initiatedBy: userId,
      idempotencyKey: 'key-12345678',
      requestHash: hash.value,
      ledgerTransactionId: null,
      failureCode: null,
      failureMessage: null,
      description: null,
      createdAt: NOW,
      updatedAt: NOW,
      version: 0,
    };
    expect(Operation.restore({ ...base, status: 'POSTED' }).status).toBe('POSTED');
    expect(() => Operation.restore({ ...base, status: 'toString' })).toThrow(InvalidValueException);
    expect(() => Operation.restore({ ...base, status: 'POSTED', type: 'WITHDRAWAL' })).toThrow(InvalidValueException);
  });
});

describe('Operation (transfer)', () => {
  const recipientId = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
  let source: Wallet;
  let destination: Wallet;

  beforeEach(() => {
    source = activeWallet();
    destination = Wallet.open({ userId: recipientId, now: NOW });
    destination.activate(NOW);
  });

  function transfer(
    over: { cents?: number; balance?: number; description?: string | null; initiatedBy?: string; to?: Wallet; from?: Wallet } = {},
  ): Operation {
    return Operation.requestTransfer({
      source: over.from ?? source,
      destination: over.to ?? destination,
      amount: Money.of(over.cents ?? 5_000),
      availableBalance: Money.of(over.balance ?? 10_000),
      description: over.description,
      initiatedBy: over.initiatedBy ?? userId,
      idempotencyKey: new IdempotencyKey('key-12345678'),
      requestHash: RequestHash.of({ type: 'TRANSFER', amountCents: '5000' }),
      now: NOW,
    });
  }

  it('starts PENDING, from the source wallet to the destination, with the description', () => {
    const op = transfer({ description: '  Almoço  ' });
    expect(op.type).toBe('TRANSFER');
    expect(op.status).toBe('PENDING');
    expect(op.sourceWalletId).toBe(source.id.value);
    expect(op.destinationWalletId).toBe(destination.id.value);
    expect(op.initiatedBy).toBe(userId);
    expect(op.description).toBe('Almoço');
  });

  it('a blank description is no description', () => {
    expect(transfer({ description: '   ' }).description).toBeNull();
  });

  it('refuses a description over 140 characters', () => {
    expect(transfer({ description: 'a'.repeat(140) }).description).toHaveLength(140);
    expect(() => transfer({ description: 'a'.repeat(141) })).toThrow(InvalidValueException);
  });

  it('can only come from the wallet of who asks for it', () => {
    expect(() => transfer({ initiatedBy: recipientId })).toThrow(InvalidValueException);
  });

  it('applies the transfer policy (e.g. the balance)', () => {
    expect(() => transfer({ cents: 10_001, balance: 10_000 })).toThrow(InsufficientBalanceException);
  });

  it('round-trips through restore with both wallets and the description', () => {
    const op = transfer({ description: 'Almoço' });
    const restored = Operation.restore({
      id: op.id.value,
      type: op.type,
      status: op.status,
      amountCents: op.amount.toString(),
      currency: 'BRL',
      sourceWalletId: op.sourceWalletId,
      destinationWalletId: op.destinationWalletId,
      reversesOperationId: null,
      forced: false,
      initiatedBy: op.initiatedBy,
      idempotencyKey: op.idempotencyKey,
      requestHash: op.requestHash,
      ledgerTransactionId: null,
      failureCode: null,
      failureMessage: null,
      description: op.description,
      createdAt: NOW,
      updatedAt: NOW,
      version: 0,
    });
    expect(restored.sourceWalletId).toBe(source.id.value);
    expect(restored.destinationWalletId).toBe(destination.id.value);
    expect(restored.description).toBe('Almoço');
  });
});

describe('Operation (reversal)', () => {
  const recipientId = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
  const operatorId = '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e';
  let sender: Wallet;
  let recipient: Wallet;

  beforeEach(() => {
    sender = activeWallet();
    recipient = Wallet.open({ userId: recipientId, now: NOW });
    recipient.activate(NOW);
  });

  function posted(op: Operation): Operation {
    op.markPosted('tx-1', NOW);
    return op;
  }

  function sent(): Operation {
    return posted(
      Operation.requestTransfer({
        source: sender,
        destination: recipient,
        amount: Money.of(2_500),
        availableBalance: Money.of(10_000),
        initiatedBy: userId,
        idempotencyKey: new IdempotencyKey('key-12345678'),
        requestHash: hash,
        now: NOW,
      }),
    );
  }

  const byOwner = (original: Operation, over: { userId?: string; giverBalance?: number; giver?: Wallet; receiver?: Wallet | null } = {}) =>
    Operation.requestReversal({
      original,
      requester: {
        by: 'OWNER',
        userId: over.userId ?? userId,
        giver: over.giver ?? recipient,
        receiver: over.receiver === undefined ? sender : over.receiver,
        giverBalance: Money.of(over.giverBalance ?? 2_500),
      },
      idempotencyKey: new IdempotencyKey('key-reversal-1'),
      requestHash: hash,
      now: LATER,
    });

  const byOperator = (original: Operation, reason = 'Duplicated by a client bug') =>
    Operation.requestReversal({
      original,
      requester: { by: 'OPERATOR', userId: operatorId, reason },
      idempotencyKey: new IdempotencyKey('key-reversal-1'),
      requestHash: hash,
      now: LATER,
    });

  it('moves the same amount the other way, PENDING, pointing to the original, not forced', () => {
    const original = sent();
    const op = byOwner(original);
    expect(op.type).toBe('REVERSAL');
    expect(op.status).toBe('PENDING');
    expect(op.amount.cents).toBe(2_500n);
    expect(op.sourceWalletId).toBe(recipient.id.value);
    expect(op.destinationWalletId).toBe(sender.id.value);
    expect(op.reversesOperationId).toBe(original.id.value);
    expect(op.forced).toBe(false);
    expect(op.initiatedBy).toBe(userId);
    expect(op.description).toBeNull();
  });

  it('of a deposit, the money goes back outside', () => {
    const made = posted(deposit(sender));
    const op = byOwner(made, { giver: sender, receiver: null, giverBalance: 10_000 });
    expect(op.sourceWalletId).toBe(sender.id.value);
    expect(op.destinationWalletId).toBeNull();
  });

  it('by the owner, needs the money to still be there: exactly the amount is enough', () => {
    expect(() => byOwner(sent(), { giverBalance: 2_499 })).toThrow(ReversalNotCoveredException);
    expect(() => byOwner(sent(), { giverBalance: -10 })).toThrow(ReversalNotCoveredException);
    expect(byOwner(sent(), { giverBalance: 2_500 }).status).toBe('PENDING');
  });

  it('by the owner, only who made it, with the wallets of the operation', () => {
    expect(() => byOwner(sent(), { userId: recipientId })).toThrow(InvalidValueException);
    expect(() => byOwner(sent(), { giver: sender, receiver: recipient })).toThrow(InvalidValueException);
  });

  it('by the owner, both wallets must be active', () => {
    const blocked = Wallet.restore({
      id: recipient.id.value,
      userId: recipientId,
      currency: 'BRL',
      status: 'BLOCKED',
      createdAt: NOW,
      updatedAt: NOW,
      version: 1,
    });
    expect(() => byOwner(sent(), { giver: blocked })).toThrow(WalletNotActiveException);
  });

  it('by an operator, is forced, needs no balance and records the trimmed reason', () => {
    const op = byOperator(sent(), '  Fraud reported  ');
    expect(op.forced).toBe(true);
    expect(op.initiatedBy).toBe(operatorId);
    expect(op.description).toBe('Fraud reported');
    expect(() => byOperator(sent(), ' ab ')).toThrow(InvalidValueException);
    expect(() => byOperator(sent(), 'a'.repeat(141))).toThrow(InvalidValueException);
  });

  it('only of a POSTED deposit or transfer', () => {
    const pending = Operation.requestTransfer({
      source: sender,
      destination: recipient,
      amount: Money.of(2_500),
      availableBalance: Money.of(10_000),
      initiatedBy: userId,
      idempotencyKey: new IdempotencyKey('key-12345678'),
      requestHash: hash,
      now: NOW,
    });
    expect(() => byOperator(pending)).toThrow(OperationNotReversibleException);
    const failed = deposit(sender);
    failed.markFailed('X', 'no', NOW);
    expect(() => byOperator(failed)).toThrow(OperationNotReversibleException);
    const reversal = posted(byOperator(sent()));
    expect(() => byOperator(reversal)).toThrow(OperationNotReversibleException);
  });

  it('round-trips through restore, and only a reversal may point to another operation', () => {
    const op = byOperator(sent());
    const row = {
      id: op.id.value,
      type: op.type,
      status: op.status,
      amountCents: op.amount.toString(),
      currency: 'BRL',
      sourceWalletId: op.sourceWalletId,
      destinationWalletId: op.destinationWalletId,
      reversesOperationId: op.reversesOperationId,
      forced: op.forced,
      initiatedBy: op.initiatedBy,
      idempotencyKey: op.idempotencyKey,
      requestHash: op.requestHash,
      ledgerTransactionId: null,
      failureCode: null,
      failureMessage: null,
      description: op.description,
      createdAt: NOW,
      updatedAt: NOW,
      version: 0,
    };
    const restored = Operation.restore(row);
    expect(restored.reversesOperationId).toBe(op.reversesOperationId);
    expect(restored.forced).toBe(true);
    expect(() => Operation.restore({ ...row, reversesOperationId: null })).toThrow(InvalidValueException);
    expect(() => Operation.restore({ ...row, type: 'TRANSFER' })).toThrow(InvalidValueException);
  });
});
