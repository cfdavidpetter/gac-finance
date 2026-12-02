import { InvalidValueException } from '@gac/core';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  IdempotencyKeyReusedException,
  InsufficientBalanceException,
  InvalidAmountException,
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
