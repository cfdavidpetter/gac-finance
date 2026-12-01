import { NotFoundException as NestNotFound } from '@nestjs/common';
import { ConcurrencyException, ConflictException, DomainException, InvalidValueException } from '@gac/core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { toErrorEnvelope } from './toErrorEnvelope.js';

describe('toErrorEnvelope', () => {
  it('keeps status and errors of an HttpException', () => {
    expect(toErrorEnvelope(new ConflictException([{ code: 'X', message: 'm' }]))).toEqual({
      statusCode: 409,
      errors: [{ code: 'X', message: 'm' }],
    });
  });

  it('maps DomainException to its code and status', () => {
    expect(toErrorEnvelope(new DomainException('RULE_BROKEN', 'nope', 422))).toEqual({
      statusCode: 422,
      errors: [{ code: 'RULE_BROKEN', message: 'nope' }],
    });
  });

  it('maps domain validation and concurrency errors to 400 and 409', () => {
    expect(toErrorEnvelope(new InvalidValueException('email: invalid email'))).toEqual({
      statusCode: 400,
      errors: [{ code: 'VALIDATION_ERROR', message: 'email: invalid email' }],
    });
    expect(toErrorEnvelope(new ConcurrencyException('User', 'u1'))).toMatchObject({
      statusCode: 409,
      errors: [{ code: 'CONCURRENT_MODIFICATION' }],
    });
  });

  it('maps ZodError to 400 VALIDATION_ERROR', () => {
    const result = z.object({ a: z.string() }).safeParse({});
    expect(toErrorEnvelope(result.error)).toMatchObject({ statusCode: 400, errors: [{ code: 'VALIDATION_ERROR' }] });
  });

  it('maps Nest 404 (unknown route) to NOT_FOUND', () => {
    expect(toErrorEnvelope(new NestNotFound('Cannot GET /x'))).toEqual({
      statusCode: 404,
      errors: [{ code: 'NOT_FOUND', message: 'Cannot GET /x' }],
    });
  });

  it('maps a Postgres unique violation to 409 CONFLICT', () => {
    const pgError = Object.assign(new Error('duplicate key'), { code: '23505', severity: 'ERROR' });
    expect(toErrorEnvelope(pgError)).toMatchObject({ statusCode: 409, errors: [{ code: 'CONFLICT' }] });
  });

  it('maps a Fastify client error (malformed JSON) to 400', () => {
    const fstError = Object.assign(new SyntaxError('Unexpected token'), { code: 'FST_ERR_CTP_INVALID_JSON_BODY', statusCode: 400 });
    expect(toErrorEnvelope(fstError)).toMatchObject({ statusCode: 400, errors: [{ code: 'VALIDATION_ERROR' }] });
  });

  it('hides details of unknown errors', () => {
    expect(toErrorEnvelope(new Error('connection string with password'))).toEqual({
      statusCode: 500,
      errors: [{ code: 'UNKNOWN_ERROR', message: 'Internal server error' }],
    });
  });
});
