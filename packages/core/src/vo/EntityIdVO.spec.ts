import { describe, expect, it } from 'vitest';
import { InvalidValueException } from '../exceptions/DomainException.js';
import { EntityIdVO } from './EntityIdVO.js';

describe('EntityIdVO', () => {
  it('generates a random uuid', () => {
    expect(new EntityIdVO().value).not.toBe(new EntityIdVO().value);
  });

  it('accepts a valid uuid and compares by value', () => {
    const id = '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f';
    expect(new EntityIdVO(id).equals(new EntityIdVO(id))).toBe(true);
  });

  it('rejects an invalid uuid', () => {
    expect(() => new EntityIdVO('not-a-uuid')).toThrow(InvalidValueException);
  });
});
