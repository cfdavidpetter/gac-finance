import type { Operation } from '../aggregates/Operation.js';

/** Read side of operations. Writes go through the UnitOfWork. */
export interface OperationRepository {
  findByIdempotencyKey(initiatedBy: string, idempotencyKey: string): Promise<Operation | null>;
}
