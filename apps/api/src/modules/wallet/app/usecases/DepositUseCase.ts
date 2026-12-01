import { type Clock, ConcurrencyException, type Logger, type UnitOfWork, type UseCase } from '@gac/core';
import type { OperationResponse } from '@gac/contracts';
import { Operation } from '../../domain/aggregates/Operation.js';
import { DuplicateIdempotencyKeyException } from '../../domain/exceptions/index.js';
import type { OperationRepository } from '../../domain/repositories/OperationRepository.js';
import type { WalletRepository } from '../../domain/repositories/WalletRepository.js';
import { IdempotencyKey } from '../../domain/vo/IdempotencyKey.js';
import { Money } from '../../domain/vo/Money.js';
import { RequestHash } from '../../domain/vo/RequestHash.js';
import type { DepositRequest } from '../dtos/inputs.js';
import { LedgerRejectedException, WalletNotFoundException } from '../exceptions/index.js';
import { LedgerTransactionFactory } from '../factories/LedgerTransactionFactory.js';
import { toOperationResponse } from '../mappers/responses.js';
import type { LedgerTransactionWriter } from '../ports/Ledger.js';

/**
 * Simulated deposit into the caller's wallet.
 *
 * 1. Idempotency: the same key returns the same operation; with a different body it is refused.
 * 2. TX1 records the intent (PENDING) before touching the ledger.
 * 3. The ledger call happens outside any database transaction.
 * 4. TX2 records the outcome. An ambiguous answer leaves the operation PENDING: retrying with the same key
 *    posts again with the same ledger reference, which the ledger deduplicates, and settles it.
 */
export class DepositUseCase implements UseCase<DepositRequest, OperationResponse> {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly wallets: WalletRepository,
    private readonly operations: OperationRepository,
    private readonly ledger: LedgerTransactionWriter,
    private readonly clock: Clock,
    private readonly logger: Logger,
  ) {}

  async execute(request: DepositRequest): Promise<OperationResponse> {
    const { userId, idempotencyKey, amountCents } = request.props;
    const hash = RequestHash.of({ type: 'DEPOSIT', amountCents });

    const existing = await this.operations.findByIdempotencyKey(userId, idempotencyKey);
    if (existing) return this.replay(existing, hash);

    const wallet = await this.wallets.findByUserId(userId);
    if (!wallet) throw new WalletNotFoundException();

    const operation = Operation.requestDeposit({
      wallet,
      amount: Money.of(amountCents),
      initiatedBy: userId,
      idempotencyKey: new IdempotencyKey(idempotencyKey),
      requestHash: hash,
      now: this.clock.now(),
    });

    try {
      await this.uow.run(async (scope) => scope.registerNew(operation));
    } catch (error) {
      // Two requests with the same key at the same time: the loser follows the winner's operation.
      if (!(error instanceof DuplicateIdempotencyKeyException)) throw error;
      const winner = await this.operations.findByIdempotencyKey(userId, idempotencyKey);
      if (!winner) throw error;
      return this.replay(winner, hash);
    }

    return this.post(operation);
  }

  private async replay(operation: Operation, hash: RequestHash): Promise<OperationResponse> {
    operation.assertSameRequest(hash);
    if (operation.status === 'PENDING') return this.post(operation);
    return this.respond(operation);
  }

  private async post(operation: Operation): Promise<OperationResponse> {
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
        return toOperationResponse(operation);
    }

    try {
      await this.uow.run(async (scope) => scope.registerDirty(operation));
    } catch (error) {
      // A concurrent retry of the same operation settled it first: answer with what it recorded.
      if (!(error instanceof ConcurrencyException)) throw error;
      const current = await this.operations.findByIdempotencyKey(operation.initiatedBy, operation.idempotencyKey);
      if (!current) throw error;
      return this.respond(current);
    }
    return this.respond(operation);
  }

  private respond(operation: Operation): OperationResponse {
    if (operation.status === 'FAILED') throw new LedgerRejectedException(operation.failure?.message ?? 'unknown reason');
    return toOperationResponse(operation);
  }
}
