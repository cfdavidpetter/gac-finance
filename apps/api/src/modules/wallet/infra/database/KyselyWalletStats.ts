import { Inject, Injectable } from '@nestjs/common';
import type { Kysely } from 'kysely';
import { BaseKyselyRepository } from '../../../../shared/infra/database/BaseKyselyRepository.js';
import { TransactionContext } from '../../../../shared/infra/database/TransactionContext.js';
import { KYSELY } from '../../../../shared/infra/database/tokens.js';
import type { DB } from '../../../../shared/infra/database/types.js';

export type OperationTotals = { type: string; status: string; count: number; amountCents: number };

/** Totals for the metrics endpoint. Counted from the table, so every API instance reports the same numbers. */
@Injectable()
export class KyselyWalletStats extends BaseKyselyRepository {
  constructor(@Inject(KYSELY) db: Kysely<DB>, tx: TransactionContext) {
    super(db, tx);
  }

  async operationTotals(): Promise<OperationTotals[]> {
    const rows = await this.qb()
      .selectFrom('operations')
      .select((eb) => ['type', 'status', eb.fn.countAll<string>().as('count'), eb.fn.sum<string>('amount_cents').as('amount')])
      .groupBy(['type', 'status'])
      .execute();
    return rows.map((r) => ({ type: r.type, status: r.status, count: Number(r.count), amountCents: Number(r.amount ?? 0) }));
  }

  /** PENDING for longer than a normal ledger round trip: the outcome is unknown and needs a look. */
  async stuckPending(olderThan: Date): Promise<number> {
    const row = await this.qb()
      .selectFrom('operations')
      .select((eb) => eb.fn.countAll<string>().as('count'))
      .where('status', '=', 'PENDING')
      .where('created_at', '<', olderThan)
      .executeTakeFirstOrThrow();
    return Number(row.count);
  }
}
