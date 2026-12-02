import { AggregateRoot, EntityIdVO, InvalidValueException } from '@gac/core';
import { WalletNotActiveException } from '../exceptions/index.js';
import { LedgerAccountRef } from '../vo/LedgerAccountRef.js';
import type { Currency } from '../vo/Money.js';

/** PROVISIONING until the ledger account exists. BLOCKED stops money in and out. */
export type WalletStatus = 'PROVISIONING' | 'ACTIVE' | 'BLOCKED';

type WalletProps = {
  userId: EntityIdVO;
  currency: Currency;
  status: WalletStatus;
  createdAt: Date;
  updatedAt: Date;
};

export type RestoreWalletInput = {
  id: string;
  userId: string;
  currency: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  version: number;
};

const STATUSES: readonly WalletStatus[] = ['PROVISIONING', 'ACTIVE', 'BLOCKED'];

/** One per user. Holds no balance: the ledger is the source of truth for money. */
export class Wallet extends AggregateRoot<WalletProps> {
  private constructor(props: WalletProps, id?: EntityIdVO, version?: number) {
    super(props, id, version);
  }

  static open(input: { userId: string; now: Date }): Wallet {
    return new Wallet({
      userId: new EntityIdVO(input.userId),
      currency: 'BRL',
      status: 'PROVISIONING',
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  static restore(input: RestoreWalletInput): Wallet {
    if (!STATUSES.includes(input.status as WalletStatus)) throw new InvalidValueException(`unknown wallet status: ${input.status}`);
    if (input.currency !== 'BRL') throw new InvalidValueException(`unsupported currency: ${input.currency}`);
    return new Wallet(
      {
        userId: new EntityIdVO(input.userId),
        currency: input.currency,
        status: input.status as WalletStatus,
        createdAt: input.createdAt,
        updatedAt: input.updatedAt,
      },
      new EntityIdVO(input.id),
      input.version,
    );
  }

  /** The ledger account exists: money can move. */
  activate(now: Date): void {
    if (this.props.status !== 'PROVISIONING') throw new WalletNotActiveException();
    this.props.status = 'ACTIVE';
    this.props.updatedAt = now;
  }

  assertCanReceive(): void {
    if (this.props.status !== 'ACTIVE') throw new WalletNotActiveException();
  }

  assertCanSend(): void {
    if (this.props.status !== 'ACTIVE') throw new WalletNotActiveException();
  }

  get ledgerAccount(): LedgerAccountRef {
    return LedgerAccountRef.userWallet(this.id.value);
  }

  get userId(): string {
    return this.props.userId.value;
  }

  get currency(): Currency {
    return this.props.currency;
  }

  get status(): WalletStatus {
    return this.props.status;
  }

  get isActive(): boolean {
    return this.props.status === 'ACTIVE';
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  get updatedAt(): Date {
    return this.props.updatedAt;
  }
}
