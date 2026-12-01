import { type ErrorCode, ErrorCodes } from '@gac/contracts';

const MESSAGES: Partial<Record<ErrorCode, string>> = {
  [ErrorCodes.INVALID_CREDENTIALS]: 'E-mail ou senha inválidos.',
  [ErrorCodes.EMAIL_ALREADY_REGISTERED]: 'Este e-mail já está cadastrado. Tente entrar.',
  [ErrorCodes.PASSWORD_REJECTED]: 'Senha não aceita. Use ao menos 8 caracteres, com um número, diferente do seu e-mail.',
  [ErrorCodes.VALIDATION_ERROR]: 'Confira os dados informados.',
  [ErrorCodes.INVALID_REFRESH_TOKEN]: 'Sua sessão expirou. Entre novamente.',
  [ErrorCodes.USER_NOT_PROVISIONED]: 'Não encontramos o seu cadastro. Fale com o suporte.',
  [ErrorCodes.IDENTITY_PROVIDER_UNAVAILABLE]: 'Serviço de login indisponível no momento. Tente de novo em instantes.',
  [ErrorCodes.API_UNAVAILABLE]: 'Serviço indisponível no momento. Tente de novo em instantes.',
  [ErrorCodes.TOO_MANY_REQUESTS]: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.',
};

export const GENERIC_ERROR_MESSAGE = 'Algo deu errado. Tente novamente.';

/** UX message for an API error code. */
export function messageFor(code: string | undefined): string {
  return (code && MESSAGES[code as ErrorCode]) || GENERIC_ERROR_MESSAGE;
}
