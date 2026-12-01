import { InvalidValueException } from '@gac/core';
import { describe, expect, it } from 'vitest';
import { IdempotencyKey } from './IdempotencyKey.js';
import { RequestHash } from './RequestHash.js';

describe('IdempotencyKey', () => {
  it.each(['8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f', 'deposit:2026-12-01:abc', 'a'.repeat(128)])('accepts %s', (key) => {
    expect(new IdempotencyKey(key).value).toBe(key);
  });

  it.each(['short', 'a'.repeat(129), 'has space here', 'emoji-💸-key'])('rejects %s', (key) => {
    expect(() => new IdempotencyKey(key)).toThrow(InvalidValueException);
  });
});

describe('RequestHash', () => {
  it('is stable and ignores field order', () => {
    expect(RequestHash.of({ a: '1', b: '2' }).equals(RequestHash.of({ b: '2', a: '1' }))).toBe(true);
    expect(RequestHash.of({ a: '1' }).value).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes with any value', () => {
    expect(RequestHash.of({ amountCents: '100' }).equals(RequestHash.of({ amountCents: '101' }))).toBe(false);
  });
});
