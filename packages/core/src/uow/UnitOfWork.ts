import type { Entity } from '../base/Entity.js';

export interface UnitOfWorkScope {
  registerNew(entity: Entity<unknown>): void;
  registerDirty(entity: Entity<unknown>): void;
  registerRemoved(entity: Entity<unknown>): void;
}

export interface UnitOfWork {
  /**
   * Opens a transaction, runs `work`, then writes the registered entities and their events (outbox)
   * and commits. Any error rolls everything back.
   */
  run<T>(work: (scope: UnitOfWorkScope) => Promise<T>): Promise<T>;
}

export interface UowRepository<E> {
  create(entity: E): Promise<void>;
  update(entity: E): Promise<void>;
  delete(entity: E): Promise<void>;
}
