import { InvalidValueException, ValueObject } from '@gac/core';
import { z } from 'zod';

export const IdempotencyKeySchema = z.string().regex(/^[\w:-]{8,128}$/, 'must have 8 to 128 characters: letters, digits, _, - or :');

/** Chosen by the client, one per intent: retrying the same intent reuses it. */
export class IdempotencyKey extends ValueObject<string> {
  constructor(value: string) {
    const result = IdempotencyKeySchema.safeParse(value);
    if (!result.success) throw new InvalidValueException(`idempotency key ${result.error.issues[0]?.message}`);
    super(result.data);
  }
}
