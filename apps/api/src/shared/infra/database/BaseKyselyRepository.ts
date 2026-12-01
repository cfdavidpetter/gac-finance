import type { Kysely, Transaction } from 'kysely';
import type { TransactionContext } from './TransactionContext.js';
import type { DB } from './types.js';

export abstract class BaseKyselyRepository {
  protected constructor(
    private readonly db: Kysely<DB>,
    private readonly tx: TransactionContext,
  ) {}

  /** Current transaction when inside a UnitOfWork, otherwise the pool. */
  protected qb(): Kysely<DB> | Transaction<DB> {
    return this.tx.current() ?? this.db;
  }
}
