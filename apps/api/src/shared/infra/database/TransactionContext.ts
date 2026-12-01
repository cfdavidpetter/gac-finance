import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable } from '@nestjs/common';
import type { Transaction } from 'kysely';
import type { DB } from './types.js';

/**
 * Holds the current transaction per async flow. Repositories are singletons, so the transaction
 * cannot live on the instance (it would leak between concurrent requests).
 */
@Injectable()
export class TransactionContext {
  private readonly als = new AsyncLocalStorage<Transaction<DB>>();

  run<T>(trx: Transaction<DB>, fn: () => Promise<T>): Promise<T> {
    return this.als.run(trx, fn);
  }

  current(): Transaction<DB> | undefined {
    return this.als.getStore();
  }
}
