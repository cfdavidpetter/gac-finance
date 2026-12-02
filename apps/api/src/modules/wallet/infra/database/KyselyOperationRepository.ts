import { Inject, Injectable } from '@nestjs/common';
import { ConcurrencyException, type UowRepository } from '@gac/core';
import type { Kysely } from 'kysely';
import { BaseKyselyRepository } from '../../../../shared/infra/database/BaseKyselyRepository.js';
import { TransactionContext } from '../../../../shared/infra/database/TransactionContext.js';
import { KYSELY } from '../../../../shared/infra/database/tokens.js';
import type { DB } from '../../../../shared/infra/database/types.js';
import type { Operation } from '../../domain/aggregates/Operation.js';
import { DuplicateIdempotencyKeyException, OperationAlreadyReversedException } from '../../domain/exceptions/index.js';
import type { OperationRepository } from '../../domain/repositories/OperationRepository.js';
import { isUniqueViolation } from '../../../../shared/infra/database/isUniqueViolation.js';
import { OperationPersistenceMapper } from './OperationPersistenceMapper.js';

@Injectable()
export class KyselyOperationRepository extends BaseKyselyRepository implements OperationRepository, UowRepository<Operation> {
  constructor(@Inject(KYSELY) db: Kysely<DB>, tx: TransactionContext) {
    super(db, tx);
  }

  async findByIdempotencyKey(initiatedBy: string, idempotencyKey: string): Promise<Operation | null> {
    const row = await this.qb()
      .selectFrom('operations')
      .selectAll()
      .where('initiated_by', '=', initiatedBy)
      .where('idempotency_key', '=', idempotencyKey)
      .executeTakeFirst();
    return row ? OperationPersistenceMapper.toDomain(row) : null;
  }

  async findById(id: string): Promise<Operation | null> {
    const row = await this.qb().selectFrom('operations').selectAll().where('id', '=', id).executeTakeFirst();
    return row ? OperationPersistenceMapper.toDomain(row) : null;
  }

  async findActiveReversalOf(operationId: string): Promise<Operation | null> {
    const row = await this.qb()
      .selectFrom('operations')
      .selectAll()
      .where('reverses_operation_id', '=', operationId)
      .where('status', 'in', ['PENDING', 'POSTED'])
      .executeTakeFirst();
    return row ? OperationPersistenceMapper.toDomain(row) : null;
  }

  async create(operation: Operation): Promise<void> {
    try {
      await this.qb().insertInto('operations').values(OperationPersistenceMapper.toRow(operation)).execute();
    } catch (error) {
      if (isUniqueViolation(error, 'operations_initiated_by_idempotency_key_key')) throw new DuplicateIdempotencyKeyException();
      // Two reversals of the same operation at once: the loser sees the winner's.
      if (isUniqueViolation(error, 'operations_reverses_operation_id_active_key')) throw new OperationAlreadyReversedException();
      throw error;
    }
  }

  /** Only the settlement fields change after creation. */
  async update(operation: Operation): Promise<void> {
    const row = OperationPersistenceMapper.toRow(operation);
    const res = await this.qb()
      .updateTable('operations')
      .set({
        status: row.status,
        ledger_transaction_id: row.ledger_transaction_id,
        failure_code: row.failure_code,
        failure_message: row.failure_message,
        updated_at: row.updated_at,
        version: operation.version + 1,
      })
      .where('id', '=', operation.id.value)
      .where('version', '=', operation.version)
      .executeTakeFirst();
    if (res.numUpdatedRows === 0n) throw new ConcurrencyException('Operation', operation.id.value);
    operation.bumpVersion();
  }

  async delete(): Promise<void> {
    throw new Error('operations are never deleted');
  }
}
