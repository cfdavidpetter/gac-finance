import { describe, expect, it } from 'vitest';
import { Operation } from '../../domain/aggregates/Operation.js';
import { Wallet } from '../../domain/aggregates/Wallet.js';
import { IdempotencyKey } from '../../domain/vo/IdempotencyKey.js';
import { LedgerAccountRef } from '../../domain/vo/LedgerAccountRef.js';
import { Money } from '../../domain/vo/Money.js';
import { RequestHash } from '../../domain/vo/RequestHash.js';
import { LedgerTransactionFactory } from './LedgerTransactionFactory.js';

const NOW = new Date('2026-12-01T12:00:00Z');
const senderId = '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f';

function activeWallet(userId: string): Wallet {
  const wallet = Wallet.open({ userId, now: NOW });
  wallet.activate(NOW);
  return wallet;
}

const common = { initiatedBy: senderId, idempotencyKey: new IdempotencyKey('key-12345678'), requestHash: RequestHash.of({ k: 'v' }), now: NOW };

describe('LedgerTransactionFactory', () => {
  it('a deposit moves money from external funding into the wallet, referenced by the operation', () => {
    const wallet = activeWallet(senderId);
    const op = Operation.requestDeposit({ ...common, wallet, amount: Money.of(10_000) });

    const tx = LedgerTransactionFactory.forOperation(op);

    expect(tx.reference).toBe(`op:${op.id.value}`);
    expect(tx.postings).toHaveLength(1);
    expect(tx.postings[0]!.from.equals(LedgerAccountRef.externalFunding())).toBe(true);
    expect(tx.postings[0]!.to.equals(wallet.ledgerAccount)).toBe(true);
    expect(tx.postings[0]!.amount.cents).toBe(10_000n);
    expect(tx.metadata).toEqual({ operationId: op.id.value, type: 'DEPOSIT', initiatedBy: senderId });
  });

  it("a transfer moves money from the sender's wallet to the recipient's", () => {
    const source = activeWallet(senderId);
    const destination = activeWallet(crypto.randomUUID());
    const op = Operation.requestTransfer({ ...common, source, destination, amount: Money.of(2_500), availableBalance: Money.of(2_500) });

    const tx = LedgerTransactionFactory.forOperation(op);

    expect(tx.postings[0]!.from.equals(source.ledgerAccount)).toBe(true);
    expect(tx.postings[0]!.to.equals(destination.ledgerAccount)).toBe(true);
    expect(tx.postings[0]!.amount.cents).toBe(2_500n);
    expect(tx.metadata.type).toBe('TRANSFER');
  });
});
