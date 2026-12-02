import { Inject, Injectable } from '@nestjs/common';
import { type Kysely, sql } from 'kysely';
import { BaseKyselyRepository } from '../../../../shared/infra/database/BaseKyselyRepository.js';
import { TransactionContext } from '../../../../shared/infra/database/TransactionContext.js';
import { KYSELY } from '../../../../shared/infra/database/tokens.js';
import type { DB } from '../../../../shared/infra/database/types.js';
import type { ActivityEntry, ActivityReader } from '../../app/ports/ActivityReader.js';
import type { OperationStatus, OperationType } from '../../domain/aggregates/Operation.js';

/** Read model: joins the users table only to show names, never to decide anything. */
@Injectable()
export class KyselyActivityReader extends BaseKyselyRepository implements ActivityReader {
  constructor(@Inject(KYSELY) db: Kysely<DB>, tx: TransactionContext) {
    super(db, tx);
  }

  async recentFor(wallet: { id: string; userId: string }, limit: number): Promise<ActivityEntry[]> {
    const rows = await this.qb()
      .selectFrom('operations as o')
      .leftJoin('wallets as dw', 'dw.id', 'o.destination_wallet_id')
      .leftJoin('users as du', 'du.id', 'dw.user_id')
      .leftJoin('wallets as sw', 'sw.id', 'o.source_wallet_id')
      .leftJoin('users as su', 'su.id', 'sw.user_id')
      .select([
        'o.id',
        'o.type',
        'o.status',
        'o.amount_cents',
        'o.source_wallet_id',
        'o.destination_wallet_id',
        'o.initiated_by',
        'o.description',
        'o.created_at',
        sql<string | null>`su.first_name || ' ' || su.last_name`.as('source_owner_name'),
        sql<string | null>`du.first_name || ' ' || du.last_name`.as('destination_owner_name'),
        (eb) =>
          eb
            .selectFrom('operations as r')
            .select('r.status')
            .whereRef('r.reverses_operation_id', '=', 'o.id')
            .where('r.status', 'in', ['PENDING', 'POSTED'])
            .limit(1)
            .as('reversal_status'),
      ])
      .where((eb) => {
        const touches = eb.or([eb('o.source_wallet_id', '=', wallet.id), eb('o.destination_wallet_id', '=', wallet.id)]);
        return eb.or([
          // An operator's reversals are started by the operator, on someone else's wallets.
          eb.and([eb('o.initiated_by', '=', wallet.userId), touches]),
          eb.and([
            eb('o.status', '=', 'POSTED'),
            eb.or([
              eb.and([eb('o.destination_wallet_id', '=', wallet.id), eb('o.type', 'in', ['TRANSFER', 'REVERSAL'])]),
              eb.and([eb('o.source_wallet_id', '=', wallet.id), eb('o.type', '=', 'REVERSAL')]),
            ]),
          ]),
        ]);
      })
      .orderBy('o.created_at', 'desc')
      .orderBy('o.id', 'desc')
      .limit(limit)
      .execute();

    return rows.map((r) => ({
      id: r.id,
      type: r.type as OperationType,
      status: r.status as OperationStatus,
      amountCents: r.amount_cents,
      sourceWalletId: r.source_wallet_id,
      destinationWalletId: r.destination_wallet_id,
      initiatedBy: r.initiated_by,
      reversalStatus: (r.reversal_status as 'PENDING' | 'POSTED' | null) ?? null,
      sourceOwnerName: r.source_owner_name,
      destinationOwnerName: r.destination_owner_name,
      description: r.description,
      createdAt: r.created_at,
    }));
  }
}
