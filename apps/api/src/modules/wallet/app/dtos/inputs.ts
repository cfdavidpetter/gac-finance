import { RequestDto } from '@gac/core';
import { TransferLimits } from '@gac/contracts';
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

/** Integer cents as a string. The range is a domain rule (Operation). */
const AmountCentsSchema = z.string().regex(/^\d{1,15}$/, 'must be a positive integer number of cents, as a string');

export const DepositSchema = z.object({
  userId: UserIdSchema,
  idempotencyKey: IdempotencyKeySchema,
  amountCents: AmountCentsSchema,
});
export type DepositProps = z.infer<typeof DepositSchema>;
export class DepositRequest extends RequestDto<DepositProps> {
  constructor(input: unknown) {
    super(input, DepositSchema);
  }
}

export const TransferSchema = z.object({
  userId: UserIdSchema,
  idempotencyKey: IdempotencyKeySchema,
  recipientId: z.uuid(),
  amountCents: AmountCentsSchema,
  /** Blank means none. */
  description: z
    .string()
    .trim()
    .max(TransferLimits.descriptionMaxLength)
    .optional()
    .transform((v) => v || undefined),
});
export type TransferProps = z.infer<typeof TransferSchema>;
export class TransferRequest extends RequestDto<TransferProps> {
  constructor(input: unknown) {
    super(input, TransferSchema);
  }
}

export const ListActivitySchema = z.object({ userId: UserIdSchema });
export type ListActivityProps = z.infer<typeof ListActivitySchema>;
export class ListActivityRequest extends RequestDto<ListActivityProps> {
  constructor(input: unknown) {
    super(input, ListActivitySchema);
  }
}

export const ReverseOperationSchema = z.object({
  userId: UserIdSchema,
  idempotencyKey: IdempotencyKeySchema,
  operationId: z.uuid(),
});
export type ReverseOperationProps = z.infer<typeof ReverseOperationSchema>;
export class ReverseOperationRequest extends RequestDto<ReverseOperationProps> {
  constructor(input: unknown) {
    super(input, ReverseOperationSchema);
  }
}

/** `userId` is the operator. The reason's length is a domain rule (ReversalPolicy). */
export const OperatorReverseOperationSchema = ReverseOperationSchema.extend({ reason: z.string().trim() });
export type OperatorReverseOperationProps = z.infer<typeof OperatorReverseOperationSchema>;
export class OperatorReverseOperationRequest extends RequestDto<OperatorReverseOperationProps> {
  constructor(input: unknown) {
    super(input, OperatorReverseOperationSchema);
  }
}

/** An empty query parameter (`from=`) is the same as none. */
const OptionalParam = z
  .string()
  .optional()
  .transform((v) => v || undefined);

/** The day format and the period rules are domain rules (StatementPeriod). */
export const GetStatementSchema = z.object({
  userId: UserIdSchema,
  from: OptionalParam,
  to: OptionalParam,
  cursor: OptionalParam,
});
export type GetStatementProps = z.infer<typeof GetStatementSchema>;
export class GetStatementRequest extends RequestDto<GetStatementProps> {
  constructor(input: unknown) {
    super(input, GetStatementSchema);
  }
}

export const ExportStatementSchema = GetStatementSchema.omit({ cursor: true });
export type ExportStatementProps = z.infer<typeof ExportStatementSchema>;
export class ExportStatementRequest extends RequestDto<ExportStatementProps> {
  constructor(input: unknown) {
    super(input, ExportStatementSchema);
  }
}
