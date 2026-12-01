import type { ZodType } from 'zod';
import { BadRequestException, HttpException } from '../exceptions/HttpException.js';

/** Validates the use case input on construction. Keeps the parsed data (zod coercions and defaults). */
export abstract class RequestDto<T> {
  private readonly _props: T;

  protected constructor(props: unknown, schema: ZodType<T>) {
    const result = schema.safeParse(props);
    if (!result.success) throw new BadRequestException(HttpException.fromZod(result.error));
    this._props = result.data;
  }

  get props(): T {
    return this._props;
  }
}
