import type { UseCase } from '@gac/core';
import { ActivityLimits, type ActivityResponse } from '@gac/contracts';
import type { WalletRepository } from '../../domain/repositories/WalletRepository.js';
import type { ListActivityRequest } from '../dtos/inputs.js';
import { WalletNotFoundException } from '../exceptions/index.js';
import { toActivityItem } from '../mappers/responses.js';
import type { ActivityReader } from '../ports/ActivityReader.js';

/** The last operations of the caller's wallet, so a received transfer shows who sent it. */
export class ListActivityUseCase implements UseCase<ListActivityRequest, ActivityResponse> {
  constructor(
    private readonly wallets: WalletRepository,
    private readonly activity: ActivityReader,
  ) {}

  async execute(request: ListActivityRequest): Promise<ActivityResponse> {
    const wallet = await this.wallets.findByUserId(request.props.userId);
    if (!wallet) throw new WalletNotFoundException();

    const entries = await this.activity.list({ wallet: { id: wallet.id.value, userId: wallet.userId }, limit: ActivityLimits.maxItems });
    const owner = { walletId: wallet.id.value, userId: wallet.userId };
    return { items: entries.map((entry) => toActivityItem(entry, owner)) };
  }
}
