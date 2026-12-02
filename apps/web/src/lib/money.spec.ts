import { describe, expect, it } from 'vitest';
import { centsFromInput, formatCents, inputFromCents, shortfallCents } from './money';

describe('formatCents', () => {
  it.each([
    ['0', 'R$ 0,00'],
    ['5', 'R$ 0,05'],
    ['10050', 'R$ 100,50'],
    ['125000', 'R$ 1.250,00'],
    ['5000000', 'R$ 50.000,00'],
    ['-8000', '-R$ 80,00'],
    ['123456789012345678', 'R$ 1.234.567.890.123.456,78'],
  ])('%s -> %s', (cents, text) => {
    expect(formatCents(cents)).toBe(text);
  });
});

describe('currency input', () => {
  it.each([
    ['', '0'],
    ['1', '1'],
    ['0,10', '10'],
    ['R$ 1.234,56', '123456'],
    ['abc', '0'],
    ['0000100', '100'],
  ])('%j -> %s cents', (text, cents) => {
    expect(centsFromInput(text)).toBe(cents);
  });

  it('caps the number of digits', () => {
    expect(centsFromInput('9'.repeat(20))).toHaveLength(12);
  });

  it('shows cents without the currency symbol', () => {
    expect(inputFromCents('0')).toBe('0,00');
    expect(inputFromCents('123456')).toBe('1.234,56');
  });
});

describe('shortfallCents', () => {
  it.each([
    ['the balance covers it', '10000', '2500', '0'],
    ['exactly the balance', '2500', '2500', '0'],
    ['one cent short', '2499', '2500', '1'],
    ['an empty wallet', '0', '2500', '2500'],
    ['a negative balance adds the debt', '-8000', '5000', '13000'],
  ])('%s', (_, balance, amount, missing) => {
    expect(shortfallCents(balance, amount)).toBe(missing);
  });
});
