import type { Clock, UseCase } from '@gac/core';
import { StatementLimits, type StatementResponse } from '@gac/contracts';
import { StatementPeriod } from '../../domain/vo/StatementPeriod.js';
import type { WalletRepository } from '../../domain/repositories/WalletRepository.js';
import type { StatementRequest } from '../dtos/inputs.js';
import { WalletNotFoundException } from '../exceptions/index.js';
import { toActivityItem } from '../mappers/responses.js';
import { ActivityCursor } from '../pagination/ActivityCursor.js';
import type { ActivityReader } from '../ports/ActivityReader.js';

/** One page of the caller's statement for a period, newest first, with the totals of the whole period. */
export class GetStatementUseCase implements UseCase<StatementRequest, StatementResponse> {
  constructor(
    private readonly wallets: WalletRepository,
    private readonly activity: ActivityReader,
    private readonly clock: Clock,
  ) {}

  async execute(request: StatementRequest): Promise<StatementResponse> {
    const { userId, from, to, cursor } = request.props;
    const period = StatementPeriod.of({ from, to, now: this.clock.now() });
    const after = cursor ? ActivityCursor.decode(cursor) : undefined;

    const wallet = await this.wallets.findByUserId(userId);
    if (!wallet) throw new WalletNotFoundException();
    const owner = { id: wallet.id.value, userId: wallet.userId };
    const range = { startsAt: period.startsAt, endsBefore: period.endsBefore };

    // One more than a page tells whether there is a next one.
    const [entries, totals] = await Promise.all([
      this.activity.list({ wallet: owner, period: range, after, limit: StatementLimits.pageSize + 1 }),
      this.activity.totals(owner, range),
    ]);
    const page = entries.slice(0, StatementLimits.pageSize);
    const last = page.at(-1);

    return {
      from: period.from,
      to: period.to,
      items: page.map((entry) => toActivityItem(entry, { walletId: owner.id, userId })),
      nextCursor: entries.length > page.length && last ? ActivityCursor.encode(last) : null,
      totals: { inCents: totals.inCents.toString(), outCents: totals.outCents.toString() },
    };
  }
}
