import { InvalidValueException } from '@gac/core';
import { describe, expect, it } from 'vitest';
import { WalletNotActiveException } from '../exceptions/index.js';
import { Wallet } from './Wallet.js';

const userId = '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f';
const NOW = new Date('2026-12-01T12:00:00Z');
const LATER = new Date('2026-12-01T12:00:05Z');

describe('Wallet', () => {
  it('opens in BRL, PROVISIONING, with its own ledger account', () => {
    const wallet = Wallet.open({ userId, now: NOW });
    expect(wallet.status).toBe('PROVISIONING');
    expect(wallet.currency).toBe('BRL');
    expect(wallet.userId).toBe(userId);
    expect(wallet.ledgerAccount.kind).toBe('USER_WALLET');
    expect(wallet.ledgerAccount.ownerId).toBe(wallet.id.value);
  });

  it('cannot receive money until activated', () => {
    const wallet = Wallet.open({ userId, now: NOW });
    expect(() => wallet.assertCanReceive()).toThrow(WalletNotActiveException);

    wallet.activate(LATER);
    expect(wallet.status).toBe('ACTIVE');
    expect(wallet.updatedAt).toBe(LATER);
    expect(() => wallet.assertCanReceive()).not.toThrow();
  });

  it('can send money only while ACTIVE', () => {
    const wallet = Wallet.open({ userId, now: NOW });
    expect(() => wallet.assertCanSend()).toThrow(WalletNotActiveException);
    wallet.activate(LATER);
    expect(() => wallet.assertCanSend()).not.toThrow();
    const blocked = Wallet.restore({ id: wallet.id.value, userId, currency: 'BRL', status: 'BLOCKED', createdAt: NOW, updatedAt: NOW, version: 1 });
    expect(() => blocked.assertCanSend()).toThrow(WalletNotActiveException);
  });

  it('activates only from PROVISIONING', () => {
    const wallet = Wallet.restore({ id: userId, userId, currency: 'BRL', status: 'BLOCKED', createdAt: NOW, updatedAt: NOW, version: 3 });
    expect(() => wallet.activate(LATER)).toThrow(WalletNotActiveException);
    expect(() => wallet.assertCanReceive()).toThrow(WalletNotActiveException);
  });

  it('refuses to restore unknown statuses or currencies', () => {
    const base = { id: userId, userId, createdAt: NOW, updatedAt: NOW, version: 0 };
    expect(() => Wallet.restore({ ...base, currency: 'BRL', status: 'CLOSED' })).toThrow(InvalidValueException);
    expect(() => Wallet.restore({ ...base, currency: 'USD', status: 'ACTIVE' })).toThrow(InvalidValueException);
  });
});
