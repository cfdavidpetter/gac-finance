import type { Clock, UseCase } from '@gac/core';
import type { OperationResponse } from '@gac/contracts';
import { Operation } from '../../domain/aggregates/Operation.js';
import { SelfTransferException } from '../../domain/exceptions/index.js';
import type { OperationRepository } from '../../domain/repositories/OperationRepository.js';
import type { WalletRepository } from '../../domain/repositories/WalletRepository.js';
import { IdempotencyKey } from '../../domain/vo/IdempotencyKey.js';
import { Money } from '../../domain/vo/Money.js';
import { RequestHash } from '../../domain/vo/RequestHash.js';
import type { TransferRequest } from '../dtos/inputs.js';
import { RecipientNotFoundException, WalletNotFoundException } from '../exceptions/index.js';
import { toOperationResponse } from '../mappers/responses.js';
import type { LedgerBalanceReader } from '../ports/Ledger.js';
import type { OperationSettlement } from '../services/OperationSettlement.js';

/**
 * Sends money from the caller's wallet to another user's. The balance is checked before (clear error, no
 * ledger call) and again by the ledger when posting, which is what stops two racing transfers from both
 * passing. The same key returns the same operation; another body is refused.
 */
export class TransferUseCase implements UseCase<TransferRequest, OperationResponse> {
  constructor(
    private readonly wallets: WalletRepository,
    private readonly operations: OperationRepository,
    private readonly balances: LedgerBalanceReader,
    private readonly settlement: OperationSettlement,
    private readonly clock: Clock,
  ) {}

  async execute(request: TransferRequest): Promise<OperationResponse> {
    const { userId, idempotencyKey, recipientId, amountCents, description } = request.props;
    const hash = RequestHash.of({ type: 'TRANSFER', amountCents, recipientId, description: description ?? '' });

    const existing = await this.operations.findByIdempotencyKey(userId, idempotencyKey);
    if (existing) return toOperationResponse(await this.settlement.replay(existing, hash));

    if (recipientId === userId) throw new SelfTransferException();
    const source = await this.wallets.findByUserId(userId);
    if (!source) throw new WalletNotFoundException();
    const destination = await this.wallets.findByUserId(recipientId);
    if (!destination) throw new RecipientNotFoundException();

    const operation = Operation.requestTransfer({
      source,
      destination,
      amount: Money.of(amountCents),
      availableBalance: await this.balances.balanceOf(source.ledgerAccount, source.currency),
      description,
      initiatedBy: userId,
      idempotencyKey: new IdempotencyKey(idempotencyKey),
      requestHash: hash,
      now: this.clock.now(),
    });
    return toOperationResponse(await this.settlement.submit(operation, hash));
  }
}
