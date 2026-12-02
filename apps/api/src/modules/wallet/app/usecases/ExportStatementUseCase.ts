import type { Clock, UseCase } from '@gac/core';
import type { ActivityItem } from '@gac/contracts';
import { StatementPeriod } from '../../domain/vo/StatementPeriod.js';
import type { WalletRepository } from '../../domain/repositories/WalletRepository.js';
import type { ExportStatementRequest } from '../dtos/inputs.js';
import { WalletNotFoundException } from '../exceptions/index.js';
import { StatementCsv } from '../exporters/StatementCsv.js';
import { toActivityItem } from '../mappers/responses.js';
import type { ActivityReader } from '../ports/ActivityReader.js';

export type StatementFile = { filename: string; content: string };

/** Read in chunks: the period is at most a year, but one person can have many operations in it. */
const CHUNK = 500;

/** The caller's whole statement for a period, as a CSV file. */
export class ExportStatementUseCase implements UseCase<ExportStatementRequest, StatementFile> {
  constructor(
    private readonly wallets: WalletRepository,
    private readonly activity: ActivityReader,
    private readonly clock: Clock,
  ) {}

  async execute(request: ExportStatementRequest): Promise<StatementFile> {
    const { userId, from, to } = request.props;
    const period = StatementPeriod.of({ from, to, now: this.clock.now() });

    const wallet = await this.wallets.findByUserId(userId);
    if (!wallet) throw new WalletNotFoundException();
    const owner = { id: wallet.id.value, userId: wallet.userId };
    const range = { startsAt: period.startsAt, endsBefore: period.endsBefore };

    const items: ActivityItem[] = [];
    let after: { createdAt: Date; id: string } | undefined;
    for (;;) {
      const entries = await this.activity.list({ wallet: owner, period: range, after, limit: CHUNK });
      items.push(...entries.map((entry) => toActivityItem(entry, { walletId: owner.id, userId })));
      const last = entries.at(-1);
      if (entries.length < CHUNK || !last) break;
      after = { createdAt: last.createdAt, id: last.id };
    }

    return { filename: `extrato-${period.from}-a-${period.to}.csv`, content: StatementCsv.render(items) };
  }
}
