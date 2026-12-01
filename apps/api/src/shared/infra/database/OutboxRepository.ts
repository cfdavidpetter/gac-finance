import { Inject, Injectable } from '@nestjs/common';
import type { DomainEvent } from '@gac/core';
import type { Kysely } from 'kysely';
import { BaseKyselyRepository } from './BaseKyselyRepository.js';
import { TransactionContext } from './TransactionContext.js';
import { KYSELY } from './tokens.js';
import type { DB } from './types.js';

@Injectable()
export class OutboxRepository extends BaseKyselyRepository {
  constructor(@Inject(KYSELY) db: Kysely<DB>, tx: TransactionContext) {
    super(db, tx);
  }

  async append(events: DomainEvent<unknown>[]): Promise<void> {
    if (!events.length) return;
    await this.qb()
      .insertInto('outbox_events')
      .values(
        events.map((e) => ({
          id: e.id,
          type: e.type,
          payload: JSON.stringify(e.payload),
          occurred_on: e.occurredOn,
          published_at: null,
          last_error: null,
        })),
      )
      .execute();
  }
}
