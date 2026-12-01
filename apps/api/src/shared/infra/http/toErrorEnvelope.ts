import { HttpException as NestHttpException } from '@nestjs/common';
import { DomainException, HttpException, type ErrorItem } from '@gac/core';
import { ErrorCodes } from '@gac/contracts';
import { ZodError } from 'zod';

export type ErrorEnvelope = { statusCode: number; errors: ErrorItem[] };

const UNIQUE_VIOLATION = '23505';

/** Maps any thrown value to the `{ statusCode, errors }` envelope. Unknown errors never leak details. */
export function toErrorEnvelope(error: unknown): ErrorEnvelope {
  if (error instanceof HttpException) return { statusCode: error.statusCode, errors: error.errors };
  if (error instanceof DomainException) {
    return { statusCode: error.statusCode, errors: [{ code: error.code, message: error.message }] };
  }
  if (error instanceof ZodError) return { statusCode: 400, errors: HttpException.fromZod(error) };
  if (error instanceof NestHttpException) {
    const statusCode = error.getStatus();
    const code = statusCode === 404 ? ErrorCodes.NOT_FOUND : statusCode < 500 ? ErrorCodes.VALIDATION_ERROR : ErrorCodes.UNKNOWN_ERROR;
    return { statusCode, errors: [{ code, message: error.message }] };
  }
  if (isPgError(error) && error.code === UNIQUE_VIOLATION) {
    return { statusCode: 409, errors: [{ code: ErrorCodes.CONFLICT, message: 'Record already exists' }] };
  }
  // Fastify client errors (malformed JSON, unsupported content type, body too large)
  if (isFastifyClientError(error)) {
    return { statusCode: error.statusCode, errors: [{ code: ErrorCodes.VALIDATION_ERROR, message: error.message }] };
  }
  return { statusCode: 500, errors: [{ code: ErrorCodes.UNKNOWN_ERROR, message: 'Internal server error' }] };
}

function isPgError(e: unknown): e is { code: string } {
  return typeof e === 'object' && e !== null && 'code' in e && typeof e.code === 'string' && 'severity' in e;
}

function isFastifyClientError(e: unknown): e is { statusCode: number; message: string } {
  return (
    e instanceof Error &&
    'code' in e &&
    typeof e.code === 'string' &&
    e.code.startsWith('FST_') &&
    'statusCode' in e &&
    typeof e.statusCode === 'number' &&
    e.statusCode >= 400 &&
    e.statusCode < 500
  );
}
