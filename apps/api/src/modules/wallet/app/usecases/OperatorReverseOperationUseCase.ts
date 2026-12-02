import type { Clock, UseCase } from '@gac/core';
import type { OperationResponse } from '@gac/contracts';
import { Operation } from '../../domain/aggregates/Operation.js';
import { OperationAlreadyReversedException } from '../../domain/exceptions/index.js';
import type { OperationRepository } from '../../domain/repositories/OperationRepository.js';
import { ReversalPolicy } from '../../domain/services/ReversalPolicy.js';
import { IdempotencyKey } from '../../domain/vo/IdempotencyKey.js';
import { RequestHash } from '../../domain/vo/RequestHash.js';
import type { OperatorReverseOperationRequest } from '../dtos/inputs.js';
import { OperationNotFoundException } from '../exceptions/index.js';
import { toOperationResponse } from '../mappers/responses.js';
import type { OperationSettlement } from '../services/OperationSettlement.js';

/**
 * An operator gives back any deposit or transfer, for an inconsistency. Goes through even when the money was
 * spent: that wallet goes negative and the next deposit covers it. The caller's role is checked by the route.
 */
export class OperatorReverseOperationUseCase implements UseCase<OperatorReverseOperationRequest, OperationResponse> {
  constructor(
    private readonly operations: OperationRepository,
    private readonly settlement: OperationSettlement,
    private readonly clock: Clock,
  ) {}

  async execute(request: OperatorReverseOperationRequest): Promise<OperationResponse> {
    const { userId, idempotencyKey, operationId, reason } = request.props;
    const hash = RequestHash.of({ type: 'REVERSAL', operationId, reason });

    const existing = await this.operations.findByIdempotencyKey(userId, idempotencyKey);
    if (existing) return toOperationResponse(await this.settlement.replay(existing, hash));

    const original = await this.operations.findById(operationId);
    if (!original) throw new OperationNotFoundException();
    ReversalPolicy.assertReversible(original);
    if (await this.operations.findActiveReversalOf(original.id.value)) throw new OperationAlreadyReversedException();

    const operation = Operation.requestReversal({
      original,
      requester: { by: 'OPERATOR', userId, reason },
      idempotencyKey: new IdempotencyKey(idempotencyKey),
      requestHash: hash,
      now: this.clock.now(),
    });
    return toOperationResponse(await this.settlement.submit(operation, hash));
  }
}
