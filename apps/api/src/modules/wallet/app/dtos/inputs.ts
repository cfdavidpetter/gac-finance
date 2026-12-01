import { RequestDto } from '@gac/core';
import { z } from 'zod';
import { IdempotencyKeySchema } from '../../domain/vo/IdempotencyKey.js';

const UserIdSchema = z.uuid();

export const GetWalletSchema = z.object({ userId: UserIdSchema });
export type GetWalletProps = z.infer<typeof GetWalletSchema>;
export class GetWalletRequest extends RequestDto<GetWalletProps> {
  constructor(input: unknown) {
    super(input, GetWalletSchema);
  }
}

export const ProvisionWalletSchema = z.object({ userId: UserIdSchema });
export type ProvisionWalletProps = z.infer<typeof ProvisionWalletSchema>;
export class ProvisionWalletRequest extends RequestDto<ProvisionWalletProps> {
  constructor(input: unknown) {
    super(input, ProvisionWalletSchema);
  }
}

export const DepositSchema = z.object({
  userId: UserIdSchema,
  idempotencyKey: IdempotencyKeySchema,
  /** Integer cents as a string. The range is a domain rule (Operation.requestDeposit). */
  amountCents: z.string().regex(/^\d{1,15}$/, 'must be a positive integer number of cents, as a string'),
});
export type DepositProps = z.infer<typeof DepositSchema>;
export class DepositRequest extends RequestDto<DepositProps> {
  constructor(input: unknown) {
    super(input, DepositSchema);
  }
}
