import type { Operation } from '../aggregates/Operation.js';

/** Read side of operations. Writes go through the UnitOfWork. */
export interface OperationRepository {
  findByIdempotencyKey(initiatedBy: string, idempotencyKey: string): Promise<Operation | null>;
  findById(id: string): Promise<Operation | null>;
  /** The reversal of `operationId` that is POSTED or still PENDING. A FAILED one does not count: it moved nothing. */
  findActiveReversalOf(operationId: string): Promise<Operation | null>;
}
