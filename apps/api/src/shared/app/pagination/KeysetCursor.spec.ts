import { InvalidValueException } from '@gac/core';
import { describe, expect, it } from 'vitest';
import { KeysetCursor } from './KeysetCursor.js';

const position = { createdAt: new Date('2026-12-01T12:00:00.123Z'), id: '5d6e7f80-91a2-4b3c-8d4e-5f6a7b8c9d0e' };

describe('KeysetCursor', () => {
  it('round-trips the position, to the millisecond', () => {
    const cursor = KeysetCursor.encode(position);
    expect(cursor).toMatch(/^[\w-]+$/);
    expect(KeysetCursor.decode(cursor)).toEqual(position);
  });

  it('refuses anything it did not produce', () => {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    for (const bad of [
      'not-a-cursor',
      encode({ t: 'yesterday', id: position.id }),
      encode({ t: position.createdAt.toISOString(), id: "1' or '1'='1" }),
      encode({ t: position.createdAt.toISOString() }),
      encode(null),
    ]) {
      expect(() => KeysetCursor.decode(bad)).toThrow(InvalidValueException);
    }
  });
});
