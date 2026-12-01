import { InvalidValueException } from '@gac/core';
import { describe, expect, it } from 'vitest';
import { PersonName } from './PersonName.js';

describe('PersonName', () => {
  it('trims both parts', () => {
    const name = new PersonName('  Ana ', ' Souza  ');
    expect([name.firstName, name.lastName]).toEqual(['Ana', 'Souza']);
  });

  it('rejects a blank part, naming the field', () => {
    expect(() => new PersonName('Ana', '   ')).toThrow(/lastName/);
    expect(() => new PersonName('', 'Souza')).toThrow(InvalidValueException);
  });

  it('rejects a part longer than 80 characters', () => {
    expect(() => new PersonName('a'.repeat(81), 'Souza')).toThrow(/firstName/);
  });
});
