import { describe, expect, it } from 'vitest';
import { DepositFormSchema, TransferFormSchema } from './schemas';

describe('DepositFormSchema', () => {
  it.each(['100', '5000000'])('accepts %s cents', (amountCents) => {
    expect(DepositFormSchema.safeParse({ amountCents }).success).toBe(true);
  });

  it.each([
    ['0', 'O valor mínimo é R$ 1,00.'],
    ['99', 'O valor mínimo é R$ 1,00.'],
    ['5000001', 'O valor máximo é R$ 50.000,00.'],
  ])('refuses %s cents', (amountCents, message) => {
    const result = DepositFormSchema.safeParse({ amountCents });
    expect(result.error?.issues[0]?.message).toBe(message);
  });
});

describe('TransferFormSchema', () => {
  it.each(['1', '5000000'])('accepts %s cents', (amountCents) => {
    expect(TransferFormSchema.safeParse({ amountCents, description: '' }).success).toBe(true);
  });

  it.each([
    ['0', 'O valor mínimo é R$ 0,01.'],
    ['5000001', 'O valor máximo é R$ 50.000,00.'],
  ])('refuses %s cents', (amountCents, message) => {
    expect(TransferFormSchema.safeParse({ amountCents, description: '' }).error?.issues[0]?.message).toBe(message);
  });

  it('accepts a message up to 140 characters, not counting the spaces around it', () => {
    expect(TransferFormSchema.safeParse({ amountCents: '100', description: ` ${'a'.repeat(140)} ` }).success).toBe(true);
    expect(TransferFormSchema.safeParse({ amountCents: '100', description: 'a'.repeat(141) }).error?.issues[0]?.message).toBe(
      'A mensagem pode ter até 140 caracteres.',
    );
  });
});
