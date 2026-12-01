import { AggregateRoot, EntityIdVO, InvalidValueException } from '@gac/core';
import { DepositLimits } from '@gac/contracts';
import { IdempotencyKeyReusedException, InvalidAmountException } from '../exceptions/index.js';
import { IdempotencyKey } from '../vo/IdempotencyKey.js';
import { Money } from '../vo/Money.js';
import { RequestHash } from '../vo/RequestHash.js';
import type { Wallet } from './Wallet.js';

export type OperationType = 'DEPOSIT';

/**
 * PENDING: recorded, the ledger has not confirmed yet (also after an ambiguous ledger answer).
 * POSTED: the ledger has the transaction. FAILED: the ledger refused it, nothing moved.
 */
export type OperationStatus = 'PENDING' | 'POSTED' | 'FAILED';

const TRANSITIONS: Record<OperationStatus, readonly OperationStatus[]> = {
  PENDING: ['POSTED', 'FAILED'],
  POSTED: [],
  FAILED: [],
};

type OperationProps = {
  type: OperationType;
  status: OperationStatus;
  amount: Money;
  walletId: EntityIdVO;
  initiatedBy: EntityIdVO;
  idempotencyKey: IdempotencyKey;
  requestHash: RequestHash;
  ledgerTransactionId: string | null;
  failure: { code: string; message: string } | null;
  createdAt: Date;
  updatedAt: Date;
};

export type RestoreOperationInput = {
  id: string;
  type: string;
  status: string;
  amountCents: string;
  currency: string;
  walletId: string;
  initiatedBy: string;
  idempotencyKey: string;
  requestHash: string;
  ledgerTransactionId: string | null;
  failureCode: string | null;
  failureMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
};

/** Intent of a money movement. The ledger posting is identified by `ledgerReference`, unique per operation. */
export class Operation extends AggregateRoot<OperationProps> {
  private constructor(props: OperationProps, id?: EntityIdVO, version?: number) {
    super(props, id, version);
  }

  /** Simulated deposit: money comes from outside into the user's wallet. */
  static requestDeposit(input: {
    wallet: Wallet;
    amount: Money;
    initiatedBy: string;
    idempotencyKey: IdempotencyKey;
    requestHash: RequestHash;
    now: Date;
  }): Operation {
    const { cents } = input.amount;
    if (cents < BigInt(DepositLimits.minCents) || cents > BigInt(DepositLimits.maxCents)) throw new InvalidAmountException();
    input.wallet.assertCanReceive();

    return new Operation({
      type: 'DEPOSIT',
      status: 'PENDING',
      amount: input.amount,
      walletId: input.wallet.id,
      initiatedBy: new EntityIdVO(input.initiatedBy),
      idempotencyKey: input.idempotencyKey,
      requestHash: input.requestHash,
      ledgerTransactionId: null,
      failure: null,
      createdAt: input.now,
      updatedAt: input.now,
    });
  }

  static restore(input: RestoreOperationInput): Operation {
    if (input.type !== 'DEPOSIT') throw new InvalidValueException(`unknown operation type: ${input.type}`);
    if (!Object.hasOwn(TRANSITIONS, input.status)) throw new InvalidValueException(`unknown operation status: ${input.status}`);
    if (input.currency !== 'BRL') throw new InvalidValueException(`unsupported currency: ${input.currency}`);
    return new Operation(
      {
        type: input.type,
        status: input.status as OperationStatus,
        amount: Money.of(input.amountCents, input.currency),
        walletId: new EntityIdVO(input.walletId),
        initiatedBy: new EntityIdVO(input.initiatedBy),
        idempotencyKey: new IdempotencyKey(input.idempotencyKey),
        requestHash: RequestHash.restore(input.requestHash),
        ledgerTransactionId: input.ledgerTransactionId,
        failure: input.failureCode ? { code: input.failureCode, message: input.failureMessage ?? '' } : null,
        createdAt: input.createdAt,
        updatedAt: input.updatedAt,
      },
      new EntityIdVO(input.id),
      input.version,
    );
  }

  /** Same key must mean same request: a different body with a used key is a client bug, not a retry. */
  assertSameRequest(hash: RequestHash): void {
    if (!this.props.requestHash.equals(hash)) throw new IdempotencyKeyReusedException();
  }

  markPosted(ledgerTransactionId: string, now: Date): void {
    this.transitionTo('POSTED', now);
    this.props.ledgerTransactionId = ledgerTransactionId;
  }

  markFailed(code: string, message: string, now: Date): void {
    this.transitionTo('FAILED', now);
    this.props.failure = { code, message };
  }

  /** Unique per operation, so posting the same operation twice never moves money twice. */
  get ledgerReference(): string {
    return `op:${this.id.value}`;
  }

  get type(): OperationType {
    return this.props.type;
  }

  get status(): OperationStatus {
    return this.props.status;
  }

  get amount(): Money {
    return this.props.amount;
  }

  get walletId(): string {
    return this.props.walletId.value;
  }

  get initiatedBy(): string {
    return this.props.initiatedBy.value;
  }

  get idempotencyKey(): string {
    return this.props.idempotencyKey.value;
  }

  get requestHash(): string {
    return this.props.requestHash.value;
  }

  get ledgerTransactionId(): string | null {
    return this.props.ledgerTransactionId;
  }

  get failure(): { code: string; message: string } | null {
    return this.props.failure;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  get updatedAt(): Date {
    return this.props.updatedAt;
  }

  private transitionTo(next: OperationStatus, now: Date): void {
    if (!TRANSITIONS[this.props.status].includes(next)) {
      throw new InvalidValueException(`operation ${this.id.value} cannot go from ${this.props.status} to ${next}`);
    }
    this.props.status = next;
    this.props.updatedAt = now;
  }
}
