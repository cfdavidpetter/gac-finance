import { DepositLimits } from '@gac/contracts';
import { z } from 'zod';
import { formatCents } from '@/lib/money';

const min = BigInt(DepositLimits.minCents);
const max = BigInt(DepositLimits.maxCents);

/** Same range as the API, so an out-of-range value never leaves the browser. */
export const DepositFormSchema = z.object({
  amountCents: z
    .string()
    .regex(/^\d+$/)
    .refine((v) => BigInt(v) >= min, `O valor mínimo é ${formatCents(String(min))}.`)
    .refine((v) => BigInt(v) <= max, `O valor máximo é ${formatCents(String(max))}.`),
});
export type DepositFormValues = z.infer<typeof DepositFormSchema>;
