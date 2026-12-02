import type { Insertable, Selectable } from 'kysely';
import type { OperationsTable } from '../../../../shared/infra/database/types.js';
import { Operation } from '../../domain/aggregates/Operation.js';

export const OperationPersistenceMapper = {
  toRow(operation: Operation): Insertable<OperationsTable> {
    return {
      id: operation.id.value,
      type: operation.type,
      status: operation.status,
      amount_cents: operation.amount.toString(),
      currency: operation.amount.currency,
      source_wallet_id: operation.sourceWalletId,
      destination_wallet_id: operation.destinationWalletId,
      reverses_operation_id: operation.reversesOperationId,
      forced: operation.forced,
      initiated_by: operation.initiatedBy,
      idempotency_key: operation.idempotencyKey,
      request_hash: operation.requestHash,
      ledger_transaction_id: operation.ledgerTransactionId,
      failure_code: operation.failure?.code ?? null,
      failure_message: operation.failure?.message ?? null,
      description: operation.description,
      version: operation.version,
      created_at: operation.createdAt,
      updated_at: operation.updatedAt,
    };
  },

  toDomain(row: Selectable<OperationsTable>): Operation {
    return Operation.restore({
      id: row.id,
      type: row.type,
      status: row.status,
      amountCents: row.amount_cents,
      currency: row.currency,
      sourceWalletId: row.source_wallet_id,
      destinationWalletId: row.destination_wallet_id,
      reversesOperationId: row.reverses_operation_id,
      forced: row.forced,
      initiatedBy: row.initiated_by,
      idempotencyKey: row.idempotency_key,
      requestHash: row.request_hash,
      ledgerTransactionId: row.ledger_transaction_id,
      failureCode: row.failure_code,
      failureMessage: row.failure_message,
      description: row.description,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      version: row.version,
    });
  },
};
