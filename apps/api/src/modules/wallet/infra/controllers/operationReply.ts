import type { OperationResponse } from '@gac/contracts';
import type { FastifyReply } from 'fastify';

/** 201 when the ledger confirmed it, 202 when the outcome is still pending (retry with the same key). */
export function replyWithOperation(reply: FastifyReply, operation: OperationResponse): OperationResponse {
  void reply.status(operation.status === 'PENDING' ? 202 : 201);
  return operation;
}
