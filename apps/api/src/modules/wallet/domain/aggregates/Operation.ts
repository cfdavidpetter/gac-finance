import { AggregateRoot, EntityIdVO, InvalidValueException } from '@gac/core';
import { DepositLimits, TransferLimits } from '@gac/contracts';
import { IdempotencyKeyReusedException, InvalidAmountException } from '../exceptions/index.js';
import { ReversalPolicy, type ReversalRequester } from '../services/ReversalPolicy.js';
import { TransferPolicy } from '../services/TransferPolicy.js';
import { IdempotencyKey } from '../vo/IdempotencyKey.js';
import { Money } from '../vo/Money.js';
import { RequestHash } from '../vo/RequestHash.js';
import type { Wallet } from './Wallet.js';

/**
 * DEPOSIT: money comes from outside into a wallet. TRANSFER: from one user's wallet to another's.
 * REVERSAL: gives back a DEPOSIT or TRANSFER; the money moves the other way, in a new ledger transaction.
 */
export type OperationType = 'DEPOSIT' | 'TRANSFER' | 'REVERSAL';

/**
 * PENDING: recorded, the ledger has not confirmed yet (also after an ambiguous ledger answer).
 * POSTED: the ledger has the transaction. FAILED: the ledger refused it, nothing moved.
 */
export type OperationStatus = 'PENDING' | 'POSTED' | 'FAILED';

const TYPES: readonly OperationType[] = ['DEPOSIT', 'TRANSFER', 'REVERSAL'];

const TRANSITIONS: Record<OperationStatus, readonly OperationStatus[]> = {
  PENDING: ['POSTED', 'FAILED'],
  POSTED: [],
  FAILED: [],
};

type OperationProps = {
  type: OperationType;
  status: OperationStatus;
  amount: Money;
  /** Where the money leaves from. Null for deposits: it comes from outside. */
  sourceWalletId: EntityIdVO | null;
  /** Where it arrives. Null for the reversal of a deposit: it goes back outside. */
  destinationWalletId: EntityIdVO | null;
  /** For a REVERSAL, the operation it gives back. */
  reversesOperationId: EntityIdVO | null;
  /** The ledger may take the source below zero (a reversal by an operator). */
  forced: boolean;
  initiatedBy: EntityIdVO;
  idempotencyKey: IdempotencyKey;
  requestHash: RequestHash;
  ledgerTransactionId: string | null;
  failure: { code: string; message: string } | null;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type RestoreOperationInput = {
  id: string;
  type: string;
  status: string;
  amountCents: string;
  currency: string;
  sourceWalletId: string | null;
  destinationWalletId: string | null;
  reversesOperationId: string | null;
  forced: boolean;
  initiatedBy: string;
  idempotencyKey: string;
  requestHash: string;
  ledgerTransactionId: string | null;
  failureCode: string | null;
  failureMessage: string | null;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
};

type RequestInput = {
  amount: Money;
  initiatedBy: string;
  idempotencyKey: IdempotencyKey;
  requestHash: RequestHash;
  now: Date;
};

/** Intent of a money movement. The ledger posting is identified by `ledgerReference`, unique per operation. */
export class Operation extends AggregateRoot<OperationProps> {
  private constructor(props: OperationProps, id?: EntityIdVO, version?: number) {
    super(props, id, version);
  }

  /** Simulated deposit: money comes from outside into the user's wallet. */
  static requestDeposit(input: RequestInput & { wallet: Wallet }): Operation {
    const { cents } = input.amount;
    if (cents < BigInt(DepositLimits.minCents) || cents > BigInt(DepositLimits.maxCents)) throw new InvalidAmountException(DepositLimits);
    input.wallet.assertCanReceive();

    return Operation.pending(input, { type: 'DEPOSIT', source: null, destination: input.wallet.id, description: null });
  }

  /** `availableBalance` is the source balance read from the ledger just before. */
  static requestTransfer(
    input: RequestInput & { source: Wallet; destination: Wallet; availableBalance: Money; description?: string | null },
  ): Operation {
    if (input.source.userId !== input.initiatedBy) throw new InvalidValueException('a transfer must come from the wallet of who asks for it');
    TransferPolicy.assertAllowed(input);
    const description = input.description?.trim() || null;
    if (description && description.length > TransferLimits.descriptionMaxLength) throw new InvalidValueException('description is too long');

    return Operation.pending(input, { type: 'TRANSFER', source: input.source.id, destination: input.destination.id, description });
  }

  /** Gives back `original`: the same amount, the other way. See ReversalPolicy for who may and when. */
  static requestReversal(input: Omit<RequestInput, 'amount' | 'initiatedBy'> & { original: Operation; requester: ReversalRequester }): Operation {
    const { original, requester } = input;
    const reason = ReversalPolicy.assertAllowed(original, requester);
    return Operation.pending(
      { ...input, amount: original.amount, initiatedBy: requester.userId },
      {
        type: 'REVERSAL',
        source: original.props.destinationWalletId,
        destination: original.props.sourceWalletId,
        description: reason,
        reverses: original.id,
        forced: requester.by === 'OPERATOR',
      },
    );
  }

  static restore(input: RestoreOperationInput): Operation {
    if (!TYPES.includes(input.type as OperationType)) throw new InvalidValueException(`unknown operation type: ${input.type}`);
    if (!Object.hasOwn(TRANSITIONS, input.status)) throw new InvalidValueException(`unknown operation status: ${input.status}`);
    if (input.currency !== 'BRL') throw new InvalidValueException(`unsupported currency: ${input.currency}`);
    if ((input.type === 'REVERSAL') !== (input.reversesOperationId !== null)) {
      throw new InvalidValueException('only a reversal points to the operation it reverses');
    }
    return new Operation(
      {
        type: input.type as OperationType,
        status: input.status as OperationStatus,
        amount: Money.of(input.amountCents, input.currency),
        sourceWalletId: input.sourceWalletId ? new EntityIdVO(input.sourceWalletId) : null,
        destinationWalletId: input.destinationWalletId ? new EntityIdVO(input.destinationWalletId) : null,
        reversesOperationId: input.reversesOperationId ? new EntityIdVO(input.reversesOperationId) : null,
        forced: input.forced,
        initiatedBy: new EntityIdVO(input.initiatedBy),
        idempotencyKey: new IdempotencyKey(input.idempotencyKey),
        requestHash: RequestHash.restore(input.requestHash),
        ledgerTransactionId: input.ledgerTransactionId,
        failure: input.failureCode ? { code: input.failureCode, message: input.failureMessage ?? '' } : null,
        description: input.description,
        createdAt: input.createdAt,
        updatedAt: input.updatedAt,
      },
      new EntityIdVO(input.id),
      input.version,
    );
  }

  private static pending(
    input: RequestInput,
    what: {
      type: OperationType;
      source: EntityIdVO | null;
      destination: EntityIdVO | null;
      description: string | null;
      reverses?: EntityIdVO;
      forced?: boolean;
    },
  ): Operation {
    return new Operation({
      type: what.type,
      status: 'PENDING',
      amount: input.amount,
      sourceWalletId: what.source,
      destinationWalletId: what.destination,
      reversesOperationId: what.reverses ?? null,
      forced: what.forced ?? false,
      initiatedBy: new EntityIdVO(input.initiatedBy),
      idempotencyKey: input.idempotencyKey,
      requestHash: input.requestHash,
      ledgerTransactionId: null,
      failure: null,
      description: what.description,
      createdAt: input.now,
      updatedAt: input.now,
    });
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

  get sourceWalletId(): string | null {
    return this.props.sourceWalletId?.value ?? null;
  }

  get destinationWalletId(): string | null {
    return this.props.destinationWalletId?.value ?? null;
  }

  get reversesOperationId(): string | null {
    return this.props.reversesOperationId?.value ?? null;
  }

  get forced(): boolean {
    return this.props.forced;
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

  get description(): string | null {
    return this.props.description;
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
