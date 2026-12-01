import { InvalidValueException, ValueObject } from '@gac/core';
import { z } from 'zod';

export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ message: 'invalid email' }));

/** Always stored trimmed and lower-cased, so lookups are case-insensitive. */
export class Email extends ValueObject<string> {
  constructor(value: string) {
    const result = EmailSchema.safeParse(value);
    if (!result.success) throw new InvalidValueException(`email: ${result.error.issues[0]?.message}`);
    super(result.data);
  }
}
