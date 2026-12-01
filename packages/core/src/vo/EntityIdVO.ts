import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ValueObject } from '../base/ValueObject.js';
import { InvalidValueException } from '../exceptions/DomainException.js';

const UuidSchema = z.uuid();

export class EntityIdVO extends ValueObject<string> {
  constructor(value: string = randomUUID()) {
    if (!UuidSchema.safeParse(value).success) throw new InvalidValueException(`invalid id: ${value}`);
    super(value);
  }
}
