import { LedgerUnavailableException } from '../../../app/exceptions/index.js';
import {
  INSUFFICIENT_FUNDS,
  type LedgerAccountProvisioner,
  type LedgerBalanceReader,
  type LedgerPostResult,
  type LedgerTransactionRequest,
  type LedgerTransactionWriter,
} from '../../../app/ports/Ledger.js';
import type { LedgerAccountRef } from '../../../domain/vo/LedgerAccountRef.js';
import { type Currency, Money } from '../../../domain/vo/Money.js';

/** A scripted answer for the next post(). `apply-then-unknown` posts and then answers as if it timed out. */
export type ScriptedPost = LedgerPostResult | 'apply-then-unknown';

/** Ledger in memory with the same semantics as the real adapter (checked by ledger.contract.ts). For tests. */
export class InMemoryLedger implements LedgerAccountProvisioner, LedgerTransactionWriter, LedgerBalanceReader {
  /** When true, every call fails as if the ledger were down. */
  unavailable = false;

  private readonly balances = new Map<string, bigint>();
  private readonly metadata = new Map<string, Record<string, string>>();
  private readonly references = new Map<string, string>();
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

    for (const p of transaction.postings) {
      // Only the external funding account may go negative (no overdraft for users yet).
      if (p.from.kind !== 'EXTERNAL_FUNDING' && this.balance(p.from, p.amount.currency) < p.amount.cents) {
        return { kind: 'rejected', code: INSUFFICIENT_FUNDS, message: 'insufficient funds' };
      }
    }
    for (const p of transaction.postings) {
      this.balances.set(balanceKey(p.from, p.amount.currency), this.balance(p.from, p.amount.currency) - p.amount.cents);
      this.balances.set(balanceKey(p.to, p.amount.currency), this.balance(p.to, p.amount.currency) + p.amount.cents);
    }
    const id = String(this.nextId++);
    this.references.set(transaction.reference, id);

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

  /** Transactions actually applied. */
  get transactionCount(): number {
    return this.references.size;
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
