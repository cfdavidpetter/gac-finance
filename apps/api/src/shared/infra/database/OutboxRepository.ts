import { Inject, Injectable } from '@nestjs/common';
import type { DomainEvent } from '@gac/core';
import { type Kysely, sql } from 'kysely';
import type { ClaimedEvent, OutboxStore } from '../outbox/OutboxRelay.js';
import { BaseKyselyRepository } from './BaseKyselyRepository.js';
import { TransactionContext } from './TransactionContext.js';
import { KYSELY } from './tokens.js';
import type { DB } from './types.js';

const MAX_ERROR_LENGTH = 1000;

@Injectable()
export class OutboxRepository extends BaseKyselyRepository implements OutboxStore {
  constructor(@Inject(KYSELY) db: Kysely<DB>, tx: TransactionContext) {
    super(db, tx);
  }

  /** Called by the UnitOfWork inside the aggregate's transaction. */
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

  /** One statement: concurrent relays skip the rows another one locked instead of waiting for them. */
  async claim(limit: number, now: Date, leaseUntil: Date): Promise<ClaimedEvent[]> {
    const rows = await this.qb()
      .updateTable('outbox_events')
      .set({ available_at: leaseUntil, attempts: sql<number>`attempts + 1` })
      .where('id', 'in', (eb) =>
        eb
          .selectFrom('outbox_events')
          .select('id')
          .where('published_at', 'is', null)
          .where('available_at', '<=', now)
          .orderBy('occurred_on')
          .limit(limit)
          .forUpdate()
          .skipLocked(),
      )
      .returning(['id', 'type', 'payload', 'occurred_on', 'attempts'])
      .execute();

    return rows
      .map((r) => ({ id: r.id, type: r.type, payload: r.payload, occurredOn: r.occurred_on, attempts: r.attempts }))
      .sort((a, b) => a.occurredOn.getTime() - b.occurredOn.getTime());
  }

  async markPublished(id: string, now: Date): Promise<void> {
    await this.qb().updateTable('outbox_events').set({ published_at: now, last_error: null }).where('id', '=', id).execute();
  }

  async markFailed(id: string, error: string, retryAt: Date): Promise<void> {
    await this.qb()
      .updateTable('outbox_events')
      .set({ available_at: retryAt, last_error: error.slice(0, MAX_ERROR_LENGTH) })
      .where('id', '=', id)
      .execute();
  }
}
