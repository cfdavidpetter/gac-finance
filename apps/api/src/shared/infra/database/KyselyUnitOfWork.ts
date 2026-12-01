import { Inject, Injectable } from '@nestjs/common';
import type { Entity, UnitOfWork, UnitOfWorkScope } from '@gac/core';
import type { Kysely } from 'kysely';
import { OutboxRepository } from './OutboxRepository.js';
import { TransactionContext } from './TransactionContext.js';
import { UnitOfWorkRegistry } from './UnitOfWorkRegistry.js';
import { KYSELY } from './tokens.js';
import type { DB } from './types.js';

class TrackingScope implements UnitOfWorkScope {
  readonly news: Entity<unknown>[] = [];
  readonly dirties: Entity<unknown>[] = [];
  readonly removeds: Entity<unknown>[] = [];

  registerNew(entity: Entity<unknown>): void {
    this.news.push(entity);
  }

  registerDirty(entity: Entity<unknown>): void {
    if (!this.dirties.includes(entity)) this.dirties.push(entity);
  }

  registerRemoved(entity: Entity<unknown>): void {
    this.removeds.push(entity);
  }

  all(): Entity<unknown>[] {
    return [...this.news, ...this.dirties, ...this.removeds];
  }
}

@Injectable()
export class KyselyUnitOfWork implements UnitOfWork {
  constructor(
    @Inject(KYSELY) private readonly db: Kysely<DB>,
    private readonly tx: TransactionContext,
    private readonly registry: UnitOfWorkRegistry,
    private readonly outbox: OutboxRepository,
  ) {}

  async run<T>(work: (scope: UnitOfWorkScope) => Promise<T>): Promise<T> {
    if (this.tx.current()) throw new Error('nested UnitOfWork is not supported');

    return this.db.transaction().execute((trx) =>
      this.tx.run(trx, async () => {
        const scope = new TrackingScope();
        const result = await work(scope);
        for (const e of scope.news) await this.registry.for(e).create(e);
        for (const e of scope.dirties) await this.registry.for(e).update(e);
        for (const e of scope.removeds) await this.registry.for(e).delete(e);
        await this.outbox.append(scope.all().flatMap((e) => e.pullEvents()));
        return result;
      }),
    );
  }
}
