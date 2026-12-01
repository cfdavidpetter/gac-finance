import type { ErrorCode } from '../error-codes.js';

export type ErrorResponse = {
  statusCode: number;
  traceId: string;
  errors: { code: ErrorCode | (string & {}); message: string }[];
};
