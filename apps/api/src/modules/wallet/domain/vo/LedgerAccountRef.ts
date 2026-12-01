import { ValueObject } from '@gac/core';

export type LedgerAccountKind = 'USER_WALLET' | 'EXTERNAL_FUNDING';

/**
 * Ledger-neutral account reference. Each ledger adapter translates it to its own address
 * (Formance: "users:<walletId>:wallet" and "world").
 */
export class LedgerAccountRef extends ValueObject<{ kind: LedgerAccountKind; ownerId: string | null }> {
  private constructor(kind: LedgerAccountKind, ownerId: string | null) {
    super({ kind, ownerId });
  }

  static userWallet(walletId: string): LedgerAccountRef {
    return new LedgerAccountRef('USER_WALLET', walletId);
  }

  /** Where simulated deposits come from. Unbounded by nature: it can go negative. */
  static externalFunding(): LedgerAccountRef {
    return new LedgerAccountRef('EXTERNAL_FUNDING', null);
  }

  get kind(): LedgerAccountKind {
    return this._value.kind;
  }

  get ownerId(): string | null {
    return this._value.ownerId;
  }
}
