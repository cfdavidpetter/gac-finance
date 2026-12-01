import { describe, expect, it } from 'vitest';
import { GENERIC_ERROR_MESSAGE, messageFor } from './errors';

describe('messageFor', () => {
  it('maps known API codes to UX messages', () => {
    expect(messageFor('INVALID_CREDENTIALS')).toBe('E-mail ou senha inválidos.');
    expect(messageFor('EMAIL_ALREADY_REGISTERED')).toMatch(/já está cadastrado/);
    expect(messageFor('TOO_MANY_REQUESTS')).toMatch(/Muitas tentativas/);
  });

  it('falls back to a generic message for unknown or missing codes', () => {
    expect(messageFor('SOMETHING_NEW')).toBe(GENERIC_ERROR_MESSAGE);
    expect(messageFor(undefined)).toBe(GENERIC_ERROR_MESSAGE);
  });
});
