import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { BadRequestException } from '../exceptions/HttpException.js';
import { RequestDto } from './RequestDto.js';

const Schema = z.object({ name: z.string().trim().min(1), page: z.coerce.number().default(1) });

class SampleRequest extends RequestDto<z.infer<typeof Schema>> {
  constructor(input: unknown) {
    super(input, Schema);
  }
}

describe('RequestDto', () => {
  it('keeps the parsed data, with coercions and defaults applied', () => {
    expect(new SampleRequest({ name: '  ana ' }).props).toEqual({ name: 'ana', page: 1 });
    expect(new SampleRequest({ name: 'ana', page: '3' }).props.page).toBe(3);
  });

  it('throws BadRequestException with one VALIDATION_ERROR per issue, prefixed by the field path', () => {
    let error: unknown;
    try {
      new SampleRequest({ name: '' });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(BadRequestException);
    const { statusCode, errors } = error as BadRequestException;
    expect(statusCode).toBe(400);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(errors[0]!.message).toMatch(/^name: /);
  });

  it('rejects a missing body', () => {
    expect(() => new SampleRequest(undefined)).toThrow(BadRequestException);
  });
});
