import type { Clock, UseCase } from '@gac/core';
import type { OperationResponse } from '@gac/contracts';
import { Operation } from '../../domain/aggregates/Operation.js';
import type { OperationRepository } from '../../domain/repositories/OperationRepository.js';
import type { WalletRepository } from '../../domain/repositories/WalletRepository.js';
import { IdempotencyKey } from '../../domain/vo/IdempotencyKey.js';
import { Money } from '../../domain/vo/Money.js';
import { RequestHash } from '../../domain/vo/RequestHash.js';
import type { DepositRequest } from '../dtos/inputs.js';
import { WalletNotFoundException } from '../exceptions/index.js';
import { toOperationResponse } from '../mappers/responses.js';
import type { OperationSettlement } from '../services/OperationSettlement.js';

/** Simulated deposit into the caller's wallet. The same key returns the same operation; another body is refused. */
export class DepositUseCase implements UseCase<DepositRequest, OperationResponse> {
  constructor(
    private readonly wallets: WalletRepository,
    private readonly operations: OperationRepository,
    private readonly settlement: OperationSettlement,
    private readonly clock: Clock,
  ) {}

  async execute(request: DepositRequest): Promise<OperationResponse> {
    const { userId, idempotencyKey, amountCents } = request.props;
    const hash = RequestHash.of({ type: 'DEPOSIT', amountCents });

    const existing = await this.operations.findByIdempotencyKey(userId, idempotencyKey);
    if (existing) return toOperationResponse(await this.settlement.replay(existing, hash));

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
    return toOperationResponse(await this.settlement.submit(operation, hash));
  }
}
