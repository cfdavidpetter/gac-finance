import { InvalidValueException } from '@gac/core';
import { describe, expect, it } from 'vitest';
import { Money } from './Money.js';

describe('Money', () => {
  it.each([
    [10050n, 10050n],
    [42, 42n],
    ['123456789012345678', 123456789012345678n],
    ['-80', -80n],
  ])('keeps %p as integer cents', (input, cents) => {
    expect(Money.of(input).cents).toBe(cents);
  });

  it.each([[1.5], [Number.MAX_SAFE_INTEGER + 1], ['10.50'], ['abc'], ['']])('rejects %p', (input) => {
    expect(() => Money.of(input)).toThrow(InvalidValueException);
  });

  it('defaults to BRL and serializes as a string of cents', () => {
    const money = Money.of(100);
    expect(money.currency).toBe('BRL');
    expect(money.toString()).toBe('100');
    expect(Money.zero().cents).toBe(0n);
  });

  it('compares by value (bigint cannot go through JSON)', () => {
    expect(Money.of(100).equals(Money.of('100'))).toBe(true);
    expect(Money.of(100).equals(Money.of(101))).toBe(false);
  });
});
