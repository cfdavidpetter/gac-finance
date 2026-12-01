import { InvalidValueException } from '@gac/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { IdempotencyKeyReusedException, InvalidAmountException, WalletNotActiveException } from '../exceptions/index.js';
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
    expect(op.walletId).toBe(wallet.id.value);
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
    op.markFailed('INSUFFICIENT_FUND', 'no money', LATER);
    expect(op.status).toBe('FAILED');
    expect(op.failure).toEqual({ code: 'INSUFFICIENT_FUND', message: 'no money' });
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
      walletId: wallet.id.value,
      initiatedBy: userId,
      idempotencyKey: 'key-12345678',
      requestHash: hash.value,
      ledgerTransactionId: null,
      failureCode: null,
      failureMessage: null,
      createdAt: NOW,
      updatedAt: NOW,
      version: 0,
    };
    expect(Operation.restore({ ...base, status: 'POSTED' }).status).toBe('POSTED');
    expect(() => Operation.restore({ ...base, status: 'toString' })).toThrow(InvalidValueException);
  });
});
