import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { INSUFFICIENT_FUNDS, type LedgerAccountProvisioner, type LedgerBalanceReader, type LedgerTransactionWriter } from '../../src/modules/wallet/app/ports/Ledger.js';
import { LedgerAccountRef } from '../../src/modules/wallet/domain/vo/LedgerAccountRef.js';
import { Money } from '../../src/modules/wallet/domain/vo/Money.js';

type Ledger = LedgerAccountProvisioner & LedgerTransactionWriter & LedgerBalanceReader;

/**
 * Behavior every ledger adapter must have. Runs against the in-memory ledger (unit) and Formance (e2e),
 * so the use case tests that rely on the in-memory one stay true for the real ledger.
 */
export function describeLedgerContract(name: string, makeLedger: () => Ledger): void {
  describe(`ledger contract: ${name}`, () => {
    const wallet = () => LedgerAccountRef.userWallet(randomUUID());
    const deposit = (to: LedgerAccountRef, cents: number, reference = `op:${randomUUID()}`) => ({
      reference,
      postings: [{ from: LedgerAccountRef.externalFunding(), to, amount: Money.of(cents) }],
      metadata: { operationId: reference },
    });

    it('a provisioned account starts at zero', async () => {
      const ledger = makeLedger();
      const account = wallet();
      await ledger.provision(account, { walletId: account.ownerId! });
      expect((await ledger.balanceOf(account, 'BRL')).cents).toBe(0n);
    });

    it('an account never used has balance zero', async () => {
      expect((await makeLedger().balanceOf(wallet(), 'BRL')).cents).toBe(0n);
    });

    it('a deposit from external funding credits the wallet', async () => {
      const ledger = makeLedger();
      const account = wallet();
      const result = await ledger.post(deposit(account, 10_050));
      expect(result).toEqual({ kind: 'posted', ledgerTransactionId: expect.any(String) });
      expect((await ledger.balanceOf(account, 'BRL')).cents).toBe(10_050n);
    });

    it('posting the same reference twice moves the money once and answers the same transaction', async () => {
      const ledger = makeLedger();
      const account = wallet();
      const tx = deposit(account, 500);
      const first = await ledger.post(tx);
      const second = await ledger.post(tx);
      expect(second).toEqual(first);
      expect((await ledger.balanceOf(account, 'BRL')).cents).toBe(500n);
    });

    it('refuses to take a user wallet below zero', async () => {
      const ledger = makeLedger();
      const from = wallet();
      await ledger.post(deposit(from, 100));
      const result = await ledger.post({
        reference: `op:${randomUUID()}`,
        postings: [{ from, to: wallet(), amount: Money.of(101) }],
        metadata: {},
      });
      expect(result).toMatchObject({ kind: 'rejected', code: INSUFFICIENT_FUNDS });
      expect((await ledger.balanceOf(from, 'BRL')).cents).toBe(100n);
    });

    it('a transfer between wallets moves the money from one to the other', async () => {
      const ledger = makeLedger();
      const [from, to] = [wallet(), wallet()];
      await ledger.post(deposit(from, 1_000));
      const result = await ledger.post({
        reference: `op:${randomUUID()}`,
        postings: [{ from, to, amount: Money.of(1_000) }],
        metadata: {},
      });
      expect(result).toEqual({ kind: 'posted', ledgerTransactionId: expect.any(String) });
      expect((await ledger.balanceOf(from, 'BRL')).cents).toBe(0n);
      expect((await ledger.balanceOf(to, 'BRL')).cents).toBe(1_000n);
    });

    describe('revert', () => {
      async function transferred(cents: number) {
        const ledger = makeLedger();
        const [from, to] = [wallet(), wallet()];
        await ledger.post(deposit(from, cents));
        const tx = await ledger.post({ reference: `op:${randomUUID()}`, postings: [{ from, to, amount: Money.of(cents) }], metadata: {} });
        if (tx.kind !== 'posted') throw new Error(`transfer not posted: ${JSON.stringify(tx)}`);
        return { ledger, from, to, id: tx.ledgerTransactionId };
      }

      it('gives the money back with a new transaction', async () => {
        const { ledger, from, to, id } = await transferred(700);
        const result = await ledger.revert({ ledgerTransactionId: id, force: false });
        expect(result).toEqual({ kind: 'posted', ledgerTransactionId: expect.any(String) });
        expect(result.kind === 'posted' && result.ledgerTransactionId).not.toBe(id);
        expect((await ledger.balanceOf(from, 'BRL')).cents).toBe(700n);
        expect((await ledger.balanceOf(to, 'BRL')).cents).toBe(0n);
      });

      it('reverting again answers the same reversal and moves nothing', async () => {
        const { ledger, from, to, id } = await transferred(700);
        const first = await ledger.revert({ ledgerTransactionId: id, force: false });
        const second = await ledger.revert({ ledgerTransactionId: id, force: true });
        expect(second).toEqual(first);
        expect((await ledger.balanceOf(from, 'BRL')).cents).toBe(700n);
        expect((await ledger.balanceOf(to, 'BRL')).cents).toBe(0n);
      });

      it('without force, refuses when the money was spent', async () => {
        const { ledger, from, to, id } = await transferred(700);
        await ledger.post({ reference: `op:${randomUUID()}`, postings: [{ from: to, to: wallet(), amount: Money.of(500) }], metadata: {} });
        const result = await ledger.revert({ ledgerTransactionId: id, force: false });
        expect(result).toMatchObject({ kind: 'rejected', code: INSUFFICIENT_FUNDS });
        expect((await ledger.balanceOf(from, 'BRL')).cents).toBe(0n);
        expect((await ledger.balanceOf(to, 'BRL')).cents).toBe(200n);
      });

      it('with force, takes the wallet below zero', async () => {
        const { ledger, from, to, id } = await transferred(700);
        await ledger.post({ reference: `op:${randomUUID()}`, postings: [{ from: to, to: wallet(), amount: Money.of(500) }], metadata: {} });
        const result = await ledger.revert({ ledgerTransactionId: id, force: true });
        expect(result.kind).toBe('posted');
        expect((await ledger.balanceOf(from, 'BRL')).cents).toBe(700n);
        expect((await ledger.balanceOf(to, 'BRL')).cents).toBe(-500n);
      });

      it('reverting a deposit sends the money back to external funding', async () => {
        const ledger = makeLedger();
        const account = wallet();
        const tx = await ledger.post(deposit(account, 300));
        const result = await ledger.revert({ ledgerTransactionId: tx.kind === 'posted' ? tx.ledgerTransactionId : '', force: false });
        expect(result.kind).toBe('posted');
        expect((await ledger.balanceOf(account, 'BRL')).cents).toBe(0n);
      });

      it('refuses a transaction that does not exist', async () => {
        const result = await makeLedger().revert({ ledgerTransactionId: '987654321', force: true });
        expect(result).toMatchObject({ kind: 'rejected', code: 'NOT_FOUND' });
      });
    });
  });
}
