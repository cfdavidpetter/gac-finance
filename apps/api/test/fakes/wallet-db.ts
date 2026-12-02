import { ConcurrencyException, type Entity, type UnitOfWork, type UnitOfWorkScope } from '@gac/core';
import type { Insertable } from 'kysely';
import { Operation } from '../../src/modules/wallet/domain/aggregates/Operation.js';
import { Wallet } from '../../src/modules/wallet/domain/aggregates/Wallet.js';
import {
  DuplicateIdempotencyKeyException,
  OperationAlreadyReversedException,
  WalletAlreadyExistsException,
} from '../../src/modules/wallet/domain/exceptions/index.js';
import type { OperationRepository } from '../../src/modules/wallet/domain/repositories/OperationRepository.js';
import type { WalletRepository } from '../../src/modules/wallet/domain/repositories/WalletRepository.js';
import { OperationPersistenceMapper } from '../../src/modules/wallet/infra/database/OperationPersistenceMapper.js';
import { WalletPersistenceMapper } from '../../src/modules/wallet/infra/database/WalletPersistenceMapper.js';
import type { OperationsTable, WalletsTable } from '../../src/shared/infra/database/types.js';

type WalletRow = Insertable<WalletsTable> & { version: number };
type OperationRow = Insertable<OperationsTable> & { version: number };

/**
 * Wallet tables in memory, with the same unique constraints and optimistic locking as Postgres.
 * Stores rows (through the real persistence mappers), so a read always returns a fresh aggregate.
 */
export class InMemoryWalletDb implements WalletRepository, OperationRepository, UnitOfWork {
  readonly wallets = new Map<string, WalletRow>();
  readonly operations = new Map<string, OperationRow>();
  /** Makes the next commit fail with this error, writing nothing. */
  failNextCommitWith?: Error;
  /** Runs right before the next commit, e.g. to simulate a concurrent writer. */
  beforeNextCommit?: () => void;

  async findByUserId(userId: string): Promise<Wallet | null> {
    const row = [...this.wallets.values()].find((w) => w.user_id === userId);
    return row ? WalletPersistenceMapper.toDomain(row as never) : null;
  }

  async findManyByIds(ids: string[]): Promise<Wallet[]> {
    return ids.flatMap((id) => {
      const row = this.wallets.get(id);
      return row ? [WalletPersistenceMapper.toDomain(row as never)] : [];
    });
  }

  async findById(id: string): Promise<Operation | null> {
    const row = this.operations.get(id);
    return row ? OperationPersistenceMapper.toDomain(row as never) : null;
  }

  async findActiveReversalOf(operationId: string): Promise<Operation | null> {
    const row = [...this.operations.values()].find((o) => o.reverses_operation_id === operationId && isActive(o.status));
    return row ? OperationPersistenceMapper.toDomain(row as never) : null;
  }

  async findByIdempotencyKey(initiatedBy: string, idempotencyKey: string): Promise<Operation | null> {
    const row = [...this.operations.values()].find((o) => o.initiated_by === initiatedBy && o.idempotency_key === idempotencyKey);
    return row ? OperationPersistenceMapper.toDomain(row as never) : null;
  }

  async run<T>(work: (scope: UnitOfWorkScope) => Promise<T>): Promise<T> {
    const news: Entity<unknown>[] = [];
    const dirties: Entity<unknown>[] = [];
    const result = await work({
      registerNew: (e) => news.push(e),
      registerDirty: (e) => dirties.push(e),
      registerRemoved: () => {
        throw new Error('not supported');
      },
    });

    const before = this.beforeNextCommit;
    this.beforeNextCommit = undefined;
    before?.();
    const failure = this.failNextCommitWith;
    this.failNextCommitWith = undefined;
    if (failure) throw failure;

    for (const e of news) this.insert(e);
    for (const e of dirties) this.update(e);
    return result;
  }

  private insert(entity: Entity<unknown>): void {
    if (entity instanceof Wallet) {
      const row = WalletPersistenceMapper.toRow(entity) as WalletRow;
      if ([...this.wallets.values()].some((w) => w.user_id === row.user_id)) throw new WalletAlreadyExistsException();
      this.wallets.set(row.id, row);
    } else if (entity instanceof Operation) {
      const row = OperationPersistenceMapper.toRow(entity) as OperationRow;
      const clash = [...this.operations.values()].some((o) => o.initiated_by === row.initiated_by && o.idempotency_key === row.idempotency_key);
      if (clash) throw new DuplicateIdempotencyKeyException();
      const reversed = row.reverses_operation_id
        && [...this.operations.values()].some((o) => o.reverses_operation_id === row.reverses_operation_id && isActive(o.status));
      if (reversed) throw new OperationAlreadyReversedException();
      this.operations.set(row.id, row);
    } else {
      throw new Error(`unexpected entity ${entity.constructor.name}`);
    }
  }

  private update(entity: Entity<unknown>): void {
    const table: Map<string, { version: number }> = entity instanceof Wallet ? this.wallets : this.operations;
    const current = table.get(entity.id.value);
    if (!current || current.version !== entity.version) throw new ConcurrencyException(entity.constructor.name, entity.id.value);
    const row = entity instanceof Wallet ? WalletPersistenceMapper.toRow(entity) : OperationPersistenceMapper.toRow(entity as Operation);
    table.set(entity.id.value, { ...row, version: entity.version + 1 });
    entity.bumpVersion();
  }
}

/** Same rule as the partial unique index on operations.reverses_operation_id. */
function isActive(status: string): boolean {
  return status === 'PENDING' || status === 'POSTED';
}
