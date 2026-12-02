import type { Clock, UseCase } from '@gac/core';
import { StatementLimits, type StatementResponse } from '@gac/contracts';
import { KeysetCursor } from '../../../../shared/app/pagination/KeysetCursor.js';
import { pageOf, rowsFor } from '../../../../shared/app/pagination/Page.js';
import { StatementPeriod } from '../../domain/vo/StatementPeriod.js';
import type { WalletRepository } from '../../domain/repositories/WalletRepository.js';
import type { GetStatementRequest } from '../dtos/inputs.js';
import { WalletNotFoundException } from '../exceptions/index.js';
import { toActivityItem } from '../mappers/responses.js';
import type { ActivityReader } from '../ports/ActivityReader.js';

/** One page of the caller's statement for a period, newest first, with the totals of the whole period. */
export class GetStatementUseCase implements UseCase<GetStatementRequest, StatementResponse> {
  constructor(
    private readonly wallets: WalletRepository,
    private readonly activity: ActivityReader,
    private readonly clock: Clock,
  ) {}

  async execute(request: GetStatementRequest): Promise<StatementResponse> {
    const { userId, from, to, cursor } = request.props;
    const period = StatementPeriod.of({ from, to, now: this.clock.now() });
    const after = cursor ? KeysetCursor.decode(cursor) : undefined;

    const wallet = await this.wallets.findByUserId(userId);
    if (!wallet) throw new WalletNotFoundException();
    const owner = { id: wallet.id.value, userId: wallet.userId };
    const range = { startsAt: period.startsAt, endsBefore: period.endsBefore };

    const [rows, totals] = await Promise.all([
      this.activity.list({ wallet: owner, period: range, after, limit: rowsFor(StatementLimits.pageSize) }),
      this.activity.totals(owner, range),
    ]);
    const page = pageOf(rows, StatementLimits.pageSize);

    return {
      from: period.from,
      to: period.to,
      items: page.items.map((entry) => toActivityItem(entry, { walletId: owner.id, userId })),
      nextCursor: page.nextCursor,
      totals: { inCents: totals.inCents.toString(), outCents: totals.outCents.toString() },
    };
  }
}
