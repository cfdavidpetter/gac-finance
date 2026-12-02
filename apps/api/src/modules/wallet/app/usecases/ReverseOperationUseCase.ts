import type { Clock, UseCase } from '@gac/core';
import type { OperationResponse } from '@gac/contracts';
import { Operation } from '../../domain/aggregates/Operation.js';
import { OperationAlreadyReversedException } from '../../domain/exceptions/index.js';
import type { OperationRepository } from '../../domain/repositories/OperationRepository.js';
import type { WalletRepository } from '../../domain/repositories/WalletRepository.js';
import { ReversalPolicy } from '../../domain/services/ReversalPolicy.js';
import { IdempotencyKey } from '../../domain/vo/IdempotencyKey.js';
import { RequestHash } from '../../domain/vo/RequestHash.js';
import type { ReverseOperationRequest } from '../dtos/inputs.js';
import { OperationNotFoundException, WalletNotFoundException } from '../exceptions/index.js';
import { toOperationResponse } from '../mappers/responses.js';
import type { LedgerBalanceReader } from '../ports/Ledger.js';
import type { OperationSettlement } from '../services/OperationSettlement.js';

/**
 * The caller gives back a deposit or transfer they made, at any time, as long as the money is still where it
 * went. Never takes a wallet below zero: the balance is checked here and again by the ledger, which is what
 * holds when the recipient spends the money at the same moment.
 */
export class ReverseOperationUseCase implements UseCase<ReverseOperationRequest, OperationResponse> {
  constructor(
    private readonly wallets: WalletRepository,
    private readonly operations: OperationRepository,
    private readonly balances: LedgerBalanceReader,
    private readonly settlement: OperationSettlement,
    private readonly clock: Clock,
  ) {}

  async execute(request: ReverseOperationRequest): Promise<OperationResponse> {
    const { userId, idempotencyKey, operationId } = request.props;
    const hash = RequestHash.of({ type: 'REVERSAL', operationId });

    const existing = await this.operations.findByIdempotencyKey(userId, idempotencyKey);
    if (existing) return toOperationResponse(await this.settlement.replay(existing, hash));

    const original = await this.operations.findById(operationId);
    if (!original || original.initiatedBy !== userId) throw new OperationNotFoundException();
    ReversalPolicy.assertReversible(original);
    if (await this.operations.findActiveReversalOf(original.id.value)) throw new OperationAlreadyReversedException();

    // The money comes back from where it went, to where it came from (nowhere, for a deposit).
    const giverId = original.destinationWalletId;
    const receiverId = original.sourceWalletId;
    const found = await this.wallets.findManyByIds([giverId, receiverId].filter((id): id is string => id !== null));
    const giver = found.find((w) => w.id.value === giverId);
    const receiver = receiverId ? found.find((w) => w.id.value === receiverId) : null;
    if (!giver || receiver === undefined) throw new WalletNotFoundException();

    const operation = Operation.requestReversal({
      original,
      requester: {
        by: 'OWNER',
        userId,
        giver,
        receiver,
        giverBalance: await this.balances.balanceOf(giver.ledgerAccount, giver.currency),
      },
      idempotencyKey: new IdempotencyKey(idempotencyKey),
      requestHash: hash,
      now: this.clock.now(),
    });
    return toOperationResponse(await this.settlement.submit(operation, hash));
  }
}
