import { InvalidValueException } from '@gac/core';
import { describe, expect, it } from 'vitest';
import { Email } from './Email.js';

describe('Email', () => {
  it('normalizes to trimmed lower case', () => {
    expect(new Email('  Ana.Souza@GAC.dev ').value).toBe('ana.souza@gac.dev');
  });

  it('compares normalized values', () => {
    expect(new Email('ANA@gac.dev').equals(new Email('ana@gac.dev'))).toBe(true);
  });

  it.each(['', 'ana', 'ana@', '@gac.dev', `${'a'.repeat(250)}@gac.dev`])('rejects %j', (value) => {
    expect(() => new Email(value)).toThrow(InvalidValueException);
  });
});
