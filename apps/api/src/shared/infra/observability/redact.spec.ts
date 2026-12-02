import { describe, expect, it } from 'vitest';
import { maskEmail, redact } from './redact.js';

describe('maskEmail', () => {
  it.each([
    ['maria@gac.dev', 'ma•••@gac.dev'],
    ['ana@gac.dev', 'a•••@gac.dev'],
    ['not an email', 'not an email'],
  ])('%s -> %s', (input, expected) => {
    expect(maskEmail(input)).toBe(expected);
  });
});

describe('redact', () => {
  it('drops secrets wherever they are', () => {
    const input = {
      email: 'maria@gac.dev',
      password: 'Secret123',
      refreshToken: 'rt',
      idempotencyKey: 'k-1',
      nested: { accessToken: 'at', authorization: 'Bearer x', clientSecret: 's', amountCents: '100' },
    };

    expect(redact(input)).toEqual({ email: 'ma•••@gac.dev', nested: { amountCents: '100' } });
  });

  it('keeps the fields that explain what happened', () => {
    expect(redact({ userId: 'u-1', recipientId: 'u-2', amountCents: '2500', description: 'Pizza', query: 'ana' })).toEqual({
      userId: 'u-1',
      recipientId: 'u-2',
      amountCents: '2500',
      description: 'Pizza',
      query: 'ana',
    });
  });

  it('turns values JSON cannot hold into strings, and cuts what is too long or too deep', () => {
    const out = redact({ big: 10n, at: new Date('2026-12-01T00:00:00Z'), long: 'x'.repeat(500), a: { b: { c: { d: { e: 1 } } } } }) as any;

    expect(out.big).toBe('10');
    expect(out.at).toBe('2026-12-01T00:00:00.000Z');
    expect(out.long).toHaveLength(201);
    expect(out.a.b.c.d).toBe('[…]');
  });

  it('masks emails inside lists and leaves the original untouched', () => {
    const input = { to: ['maria@gac.dev'], password: 'x' };

    expect(redact(input)).toEqual({ to: ['ma•••@gac.dev'] });
    expect(input.password).toBe('x');
  });
});
