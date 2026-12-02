import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { LedgerAccountRef } from '../../src/modules/wallet/domain/vo/LedgerAccountRef.js';
import { Money } from '../../src/modules/wallet/domain/vo/Money.js';
import { describeLedgerContract } from '../contracts/ledger.contract.js';
import { InMemoryLedger } from './ledger.js';

describeLedgerContract('in memory', () => new InMemoryLedger());

describe('InMemoryLedger test controls', () => {
  const account = LedgerAccountRef.userWallet(randomUUID());
  const tx = { reference: 'op:1', postings: [{ from: LedgerAccountRef.externalFunding(), to: account, amount: Money.of(100) }], metadata: {} };

  it('apply-then-unknown applies the transaction but answers unknown', async () => {
    const ledger = new InMemoryLedger();
    ledger.scriptPosts('apply-then-unknown');
    expect(await ledger.post(tx)).toMatchObject({ kind: 'unknown' });
    expect((await ledger.balanceOf(account, 'BRL')).cents).toBe(100n);
    expect(await ledger.post(tx)).toMatchObject({ kind: 'posted' });
    expect(ledger.transactionCount).toBe(1);
  });

  it('a scripted answer does not apply the transaction', async () => {
    const ledger = new InMemoryLedger();
    ledger.scriptPosts({ kind: 'unknown', reason: 'timeout' });
    expect(await ledger.post(tx)).toEqual({ kind: 'unknown', reason: 'timeout' });
    expect(ledger.transactionCount).toBe(0);
  });

  it('when unavailable, reads and provisioning throw and posts are unknown', async () => {
    const ledger = new InMemoryLedger();
    ledger.unavailable = true;
    await expect(ledger.balanceOf(account, 'BRL')).rejects.toMatchObject({ statusCode: 503 });
    await expect(ledger.provision(account, {})).rejects.toMatchObject({ statusCode: 503 });
    expect(await ledger.post(tx)).toMatchObject({ kind: 'unknown' });
  });
});
