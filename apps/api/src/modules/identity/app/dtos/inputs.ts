import { RequestDto } from '@gac/core';
import { UserSearchLimits } from '@gac/contracts';
import { z } from 'zod';
import { EmailSchema } from '../../domain/vo/Email.js';
import { NamePartSchema } from '../../domain/vo/PersonName.js';

/** Mirrors the realm password policy (length(8) and digits(1)), so most failures never reach Keycloak. */
const PasswordSchema = z
  .string()
  .min(8, 'must have at least 8 characters')
  .max(128, 'must have at most 128 characters')
  .regex(/\d/, 'must contain at least one digit');

const RefreshTokenSchema = z.string().min(1).max(8192);

export const SignUpSchema = z.object({
  email: EmailSchema,
  password: PasswordSchema,
  firstName: NamePartSchema,
  lastName: NamePartSchema,
});
export type SignUpProps = z.infer<typeof SignUpSchema>;
export class SignUpRequest extends RequestDto<SignUpProps> {
  constructor(input: unknown) {
    super(input, SignUpSchema);
  }
}

export const SignInSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1).max(128),
});
export type SignInProps = z.infer<typeof SignInSchema>;
export class SignInRequest extends RequestDto<SignInProps> {
  constructor(input: unknown) {
    super(input, SignInSchema);
  }
}

export const RefreshSessionSchema = z.object({ refreshToken: RefreshTokenSchema });
export type RefreshSessionProps = z.infer<typeof RefreshSessionSchema>;
export class RefreshSessionRequest extends RequestDto<RefreshSessionProps> {
  constructor(input: unknown) {
    super(input, RefreshSessionSchema);
  }
}

export const SignOutSchema = z.object({ refreshToken: RefreshTokenSchema });
export type SignOutProps = z.infer<typeof SignOutSchema>;
export class SignOutRequest extends RequestDto<SignOutProps> {
  constructor(input: unknown) {
    super(input, SignOutSchema);
  }
}

export const GetMeSchema = z.object({ userId: z.uuid() });
export type GetMeProps = z.infer<typeof GetMeSchema>;
export class GetMeRequest extends RequestDto<GetMeProps> {
  constructor(input: unknown) {
    super(input, GetMeSchema);
  }
}

export const SearchUsersSchema = z.object({
  userId: z.uuid(),
  query: z.string().trim().min(UserSearchLimits.minQueryLength).max(UserSearchLimits.maxQueryLength),
});
export type SearchUsersProps = z.infer<typeof SearchUsersSchema>;
export class SearchUsersRequest extends RequestDto<SearchUsersProps> {
  constructor(input: unknown) {
    super(input, SearchUsersSchema);
  }
}
