import { describe, expect, it } from 'vitest';
import { DepositFormSchema } from './schemas';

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
