import { LedgerUnavailableException } from '../../src/modules/wallet/app/exceptions/index.js';
import {
  INSUFFICIENT_FUNDS,
  type LedgerAccountProvisioner,
  type LedgerBalanceReader,
  type LedgerPostResult,
  type LedgerPosting,
  type LedgerRevertRequest,
  type LedgerTransactionRequest,
  type LedgerTransactionWriter,
} from '../../src/modules/wallet/app/ports/Ledger.js';
import type { LedgerAccountRef } from '../../src/modules/wallet/domain/vo/LedgerAccountRef.js';
import { type Currency, Money } from '../../src/modules/wallet/domain/vo/Money.js';

/** A scripted answer for the next post() or revert(). `apply-then-unknown` applies and then answers as if it timed out. */
export type ScriptedPost = LedgerPostResult | 'apply-then-unknown';

/** Ledger in memory with the same semantics as the real adapter (checked by ledger.contract.ts). For tests. */
export class InMemoryLedger implements LedgerAccountProvisioner, LedgerTransactionWriter, LedgerBalanceReader {
  /** When true, every call fails as if the ledger were down. */
  unavailable = false;

  private readonly balances = new Map<string, bigint>();
  private readonly metadata = new Map<string, Record<string, string>>();
  private readonly references = new Map<string, string>();
  private readonly transactions = new Map<string, LedgerPosting[]>();
  /** Original transaction id -> the one that reverted it. */
  private readonly reversals = new Map<string, string>();
  private readonly script: ScriptedPost[] = [];
  private nextId = 0;

  async provision(account: LedgerAccountRef, metadata: Record<string, string>): Promise<void> {
    if (this.unavailable) throw new LedgerUnavailableException();
    this.metadata.set(key(account), { ...this.metadata.get(key(account)), ...metadata });
  }

  async post(transaction: LedgerTransactionRequest): Promise<LedgerPostResult> {
    const scripted = this.script.shift();
    if (scripted && scripted !== 'apply-then-unknown') return scripted;
    if (this.unavailable) return { kind: 'unknown', reason: 'ledger unavailable' };

    const existing = this.references.get(transaction.reference);
    if (existing) return { kind: 'posted', ledgerTransactionId: existing };

    if (!this.covered(transaction.postings)) return { kind: 'rejected', code: INSUFFICIENT_FUNDS, message: 'insufficient funds' };
    const id = this.apply(transaction.postings);
    this.references.set(transaction.reference, id);

    if (scripted === 'apply-then-unknown') return { kind: 'unknown', reason: 'timeout after the ledger applied it' };
    return { kind: 'posted', ledgerTransactionId: id };
  }

  async revert(request: LedgerRevertRequest): Promise<LedgerPostResult> {
    const scripted = this.script.shift();
    if (scripted && scripted !== 'apply-then-unknown') return scripted;
    if (this.unavailable) return { kind: 'unknown', reason: 'ledger unavailable' };

    const done = this.reversals.get(request.ledgerTransactionId);
    if (done) return { kind: 'posted', ledgerTransactionId: done };
    const original = this.transactions.get(request.ledgerTransactionId);
    if (!original) return { kind: 'rejected', code: 'NOT_FOUND', message: 'transaction not found' };

    const back = original.map((p) => ({ from: p.to, to: p.from, amount: p.amount }));
    if (!request.force && !this.covered(back)) return { kind: 'rejected', code: INSUFFICIENT_FUNDS, message: 'insufficient funds' };
    const id = this.apply(back);
    this.reversals.set(request.ledgerTransactionId, id);

    if (scripted === 'apply-then-unknown') return { kind: 'unknown', reason: 'timeout after the ledger applied it' };
    return { kind: 'posted', ledgerTransactionId: id };
  }

  async balanceOf(account: LedgerAccountRef, currency: Currency): Promise<Money> {
    if (this.unavailable) throw new LedgerUnavailableException();
    return Money.of(this.balance(account, currency), currency);
  }

  /** Sets a balance directly, e.g. a negative one that only a reversal could produce. */
  setBalance(account: LedgerAccountRef, money: Money): void {
    this.balances.set(balanceKey(account, money.currency), money.cents);
  }

  /** Answers for the next post() calls, in order. */
  scriptPosts(...results: ScriptedPost[]): void {
    this.script.push(...results);
  }

  metadataOf(account: LedgerAccountRef): Record<string, string> | undefined {
    return this.metadata.get(key(account));
  }

  /** Transactions actually applied, reversals included. */
  get transactionCount(): number {
    return this.transactions.size;
  }

  /** Only the external funding account may go negative, unless a reversal is forced. */
  private covered(postings: LedgerPosting[]): boolean {
    return postings.every((p) => p.from.kind === 'EXTERNAL_FUNDING' || this.balance(p.from, p.amount.currency) >= p.amount.cents);
  }

  private apply(postings: LedgerPosting[]): string {
    for (const p of postings) {
      this.balances.set(balanceKey(p.from, p.amount.currency), this.balance(p.from, p.amount.currency) - p.amount.cents);
      this.balances.set(balanceKey(p.to, p.amount.currency), this.balance(p.to, p.amount.currency) + p.amount.cents);
    }
    const id = String(this.nextId++);
    this.transactions.set(id, postings);
    return id;
  }

  private balance(account: LedgerAccountRef, currency: Currency): bigint {
    return this.balances.get(balanceKey(account, currency)) ?? 0n;
  }
}

function key(account: LedgerAccountRef): string {
  return `${account.kind}:${account.ownerId ?? ''}`;
}

function balanceKey(account: LedgerAccountRef, currency: Currency): string {
  return `${key(account)}:${currency}`;
}
