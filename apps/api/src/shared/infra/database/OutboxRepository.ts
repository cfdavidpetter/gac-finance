import { Inject, Injectable } from '@nestjs/common';
import type { DomainEvent } from '@gac/core';
import { context, propagation } from '@opentelemetry/api';
import { type Kysely, sql } from 'kysely';
import { currentTrace } from '../observability/RequestContext.js';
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
    const traceContext = JSON.stringify(currentTraceContext());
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
          trace_context: traceContext,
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
      .returning(['id', 'type', 'payload', 'occurred_on', 'attempts', 'trace_context'])
      .execute();

    return rows
      .map((r) => ({
        id: r.id,
        type: r.type,
        payload: r.payload,
        occurredOn: r.occurred_on,
        attempts: r.attempts,
        traceContext: r.trace_context ?? {},
      }))
      .sort((a, b) => a.occurredOn.getTime() - b.occurredOn.getTime());
  }

  /** Events not delivered yet, and how long the oldest one has waited. */
  async backlog(now: Date): Promise<{ pending: number; oldestAgeSeconds: number }> {
    const row = await this.qb()
      .selectFrom('outbox_events')
      .select((eb) => [eb.fn.countAll<string>().as('pending'), eb.fn.min('occurred_on').as('oldest')])
      .where('published_at', 'is', null)
      .executeTakeFirstOrThrow();
    const oldest = row.oldest ? new Date(row.oldest as Date) : null;
    return { pending: Number(row.pending), oldestAgeSeconds: oldest ? Math.max(0, (now.getTime() - oldest.getTime()) / 1000) : 0 };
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

/** traceparent (when tracing is on) plus the plain trace id, which keeps logs joined even without tracing. */
function currentTraceContext(): Record<string, string> {
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  const { traceId } = currentTrace();
  return traceId ? { ...carrier, trace_id: traceId } : carrier;
}
