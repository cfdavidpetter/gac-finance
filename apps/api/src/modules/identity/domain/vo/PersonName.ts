import { InvalidValueException, ValueObject } from '@gac/core';
import { z } from 'zod';

export const NamePartSchema = z.string().trim().min(1, 'is required').max(80, 'must have at most 80 characters');

export class PersonName extends ValueObject<{ firstName: string; lastName: string }> {
  constructor(firstName: string, lastName: string) {
    super({ firstName: parse('firstName', firstName), lastName: parse('lastName', lastName) });
  }

  get firstName(): string {
    return this._value.firstName;
  }

  get lastName(): string {
    return this._value.lastName;
  }
}

function parse(field: string, value: string): string {
  const result = NamePartSchema.safeParse(value);
  if (!result.success) throw new InvalidValueException(`${field}: ${result.error.issues[0]?.message}`);
  return result.data;
}
