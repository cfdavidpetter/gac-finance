import { describe, expect, it } from 'vitest';
import { Wallet } from '../aggregates/Wallet.js';
import {
  InsufficientBalanceException,
  InvalidAmountException,
  SelfTransferException,
  WalletNotActiveException,
} from '../exceptions/index.js';
import { Money } from '../vo/Money.js';
import { TransferPolicy } from './TransferPolicy.js';

const NOW = new Date('2026-12-01T12:00:00Z');

function wallet(status: 'ACTIVE' | 'PROVISIONING' | 'BLOCKED' = 'ACTIVE'): Wallet {
  const w = Wallet.open({ userId: crypto.randomUUID(), now: NOW });
  if (status === 'PROVISIONING') return w;
  w.activate(NOW);
  if (status === 'ACTIVE') return w;
  return Wallet.restore({ id: w.id.value, userId: w.userId, currency: 'BRL', status, createdAt: NOW, updatedAt: NOW, version: 1 });
}

function check(over: { cents?: number; balance?: number; source?: Wallet; destination?: Wallet } = {}) {
  return () =>
    TransferPolicy.assertAllowed({
      source: over.source ?? wallet(),
      destination: over.destination ?? wallet(),
      amount: Money.of(over.cents ?? 5_000),
      availableBalance: Money.of(over.balance ?? 10_000),
    });
}

function shortfallOf(fn: () => void): bigint | null | undefined {
  try {
    fn();
  } catch (error) {
    if (error instanceof InsufficientBalanceException) return error.shortfallCents;
    throw error;
  }
  return undefined;
}

describe('TransferPolicy', () => {
  it('allows a transfer the balance covers, including all of it', () => {
    expect(check()).not.toThrow();
    expect(check({ cents: 10_000, balance: 10_000 })).not.toThrow();
  });

  it.each([
    ['R$ 0,01 (minimum)', 1],
    ['R$ 50.000,00 (maximum)', 5_000_000],
  ])('accepts %s', (_, cents) => {
    expect(check({ cents, balance: 5_000_000 })).not.toThrow();
  });

  it.each([
    ['zero', 0],
    ['above the maximum', 5_000_001],
  ])('refuses an amount %s', (_, cents) => {
    expect(check({ cents, balance: 10_000_000 })).toThrow(InvalidAmountException);
  });

  it('refuses sending to the same wallet', () => {
    const same = wallet();
    expect(check({ source: same, destination: same })).toThrow(SelfTransferException);
  });

  it.each(['PROVISIONING', 'BLOCKED'] as const)('refuses when the source wallet is %s', (status) => {
    expect(check({ source: wallet(status) })).toThrow(WalletNotActiveException);
  });

  it.each(['PROVISIONING', 'BLOCKED'] as const)('refuses when the destination wallet is %s', (status) => {
    expect(check({ destination: wallet(status) })).toThrow(WalletNotActiveException);
  });

  it('refuses one cent over the balance, saying how much is missing', () => {
    expect(shortfallOf(check({ cents: 10_001, balance: 10_000 }))).toBe(1n);
  });

  it('with a zero balance, the whole amount is missing', () => {
    expect(shortfallOf(check({ cents: 5_000, balance: 0 }))).toBe(5_000n);
  });

  it('with a negative balance, the debt is added to what is missing', () => {
    // -R$ 80,00 and a R$ 50,00 transfer: R$ 130,00 must come in first.
    expect(shortfallOf(check({ cents: 5_000, balance: -8_000 }))).toBe(13_000n);
  });
});
