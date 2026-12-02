import { type Clock, ConcurrencyException, type Logger, type UnitOfWork } from '@gac/core';
import type { Operation } from '../../domain/aggregates/Operation.js';
import { DuplicateIdempotencyKeyException, InsufficientBalanceException } from '../../domain/exceptions/index.js';
import type { OperationRepository } from '../../domain/repositories/OperationRepository.js';
import type { RequestHash } from '../../domain/vo/RequestHash.js';
import { LedgerRejectedException } from '../exceptions/index.js';
import { LedgerTransactionFactory } from '../factories/LedgerTransactionFactory.js';
import { INSUFFICIENT_FUNDS, type LedgerTransactionWriter } from '../ports/Ledger.js';

/**
 * Takes a requested operation to the ledger, the same way for every type:
 *
 * 1. TX1 records the intent (PENDING) before touching the ledger.
 * 2. The ledger call happens outside any database transaction.
 * 3. TX2 records the outcome. An ambiguous answer leaves the operation PENDING: retrying with the same key
 *    posts again with the same ledger reference, which the ledger deduplicates, and settles it.
 *
 * Answers the settled operation; a FAILED one is thrown as the error the client should see.
 */
export class OperationSettlement {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly operations: OperationRepository,
    private readonly ledger: LedgerTransactionWriter,
    private readonly clock: Clock,
    private readonly logger: Logger,
  ) {}

  /** A new operation. Two requests with the same key at the same time: the loser follows the winner's. */
  async submit(operation: Operation, hash: RequestHash): Promise<Operation> {
    try {
      await this.uow.run(async (scope) => scope.registerNew(operation));
    } catch (error) {
      if (!(error instanceof DuplicateIdempotencyKeyException)) throw error;
      const winner = await this.operations.findByIdempotencyKey(operation.initiatedBy, operation.idempotencyKey);
      if (!winner) throw error;
      return this.replay(winner, hash);
    }
    return this.post(operation);
  }

  /** The same idempotency key again: the same answer, after settling it if it was still pending. */
  async replay(operation: Operation, hash: RequestHash): Promise<Operation> {
    operation.assertSameRequest(hash);
    if (operation.status === 'PENDING') return this.post(operation);
    return settled(operation);
  }

  private async post(operation: Operation): Promise<Operation> {
    const result = await this.ledger.post(LedgerTransactionFactory.forOperation(operation));
    const now = this.clock.now();

    switch (result.kind) {
      case 'posted':
        operation.markPosted(result.ledgerTransactionId, now);
        break;
      case 'rejected':
        operation.markFailed(result.code, result.message, now);
        break;
      case 'unknown':
        this.logger.warn('ledger outcome unknown, operation left PENDING', { operationId: operation.id.value, reason: result.reason });
        return operation;
    }

    try {
      await this.uow.run(async (scope) => scope.registerDirty(operation));
    } catch (error) {
      // A concurrent retry of the same operation settled it first: answer with what it recorded.
      if (!(error instanceof ConcurrencyException)) throw error;
      const current = await this.operations.findByIdempotencyKey(operation.initiatedBy, operation.idempotencyKey);
      if (!current) throw error;
      return settled(current);
    }
    return settled(operation);
  }
}

function settled(operation: Operation): Operation {
  if (operation.status !== 'FAILED') return operation;
  if (operation.failure?.code === INSUFFICIENT_FUNDS) throw new InsufficientBalanceException();
  throw new LedgerRejectedException(operation.failure?.message ?? 'unknown reason');
}
