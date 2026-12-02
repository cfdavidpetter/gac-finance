import { describe, expect, it } from 'vitest';
import { RequestHash } from './RequestHash.js';

describe('RequestHash', () => {
  it('is the same for the same fields in any order', () => {
    expect(RequestHash.of({ a: '1', b: '2' }).equals(RequestHash.of({ b: '2', a: '1' }))).toBe(true);
  });

  it('changes when any value changes', () => {
    expect(RequestHash.of({ a: '1', b: '2' }).equals(RequestHash.of({ a: '1', b: '3' }))).toBe(false);
  });

  it('does not mix up values that concatenate to the same text', () => {
    expect(RequestHash.of({ a: '12', b: '3' }).equals(RequestHash.of({ a: '1', b: '23' }))).toBe(false);
  });

  it('restores to an equal hash', () => {
    const hash = RequestHash.of({ a: '1' });
    expect(RequestHash.restore(hash.value).equals(hash)).toBe(true);
  });
});
