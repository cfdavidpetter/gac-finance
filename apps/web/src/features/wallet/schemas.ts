import { DepositLimits, TransferLimits } from '@gac/contracts';
import { z } from 'zod';
import { formatCents } from '@/lib/money';

/** Cents typed in a currency field, inside [min, max]. Same range as the API, so it never leaves the browser out of range. */
function amountInRange(limits: { minCents: number; maxCents: number }) {
  const min = BigInt(limits.minCents);
  const max = BigInt(limits.maxCents);
  return z
    .string()
    .regex(/^\d+$/)
    .refine((v) => BigInt(v) >= min, `O valor mínimo é ${formatCents(String(min))}.`)
    .refine((v) => BigInt(v) <= max, `O valor máximo é ${formatCents(String(max))}.`);
}

export const DepositFormSchema = z.object({ amountCents: amountInRange(DepositLimits) });
export type DepositFormValues = z.infer<typeof DepositFormSchema>;

export const TransferFormSchema = z.object({
  amountCents: amountInRange(TransferLimits),
  description: z
    .string()
    .trim()
    .max(TransferLimits.descriptionMaxLength, `A mensagem pode ter até ${TransferLimits.descriptionMaxLength} caracteres.`),
});
export type TransferFormValues = z.infer<typeof TransferFormSchema>;
