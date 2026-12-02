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
  [ErrorCodes.WALLET_NOT_FOUND]: 'Sua carteira ainda está sendo preparada. Tente de novo em instantes.',
  [ErrorCodes.WALLET_NOT_ACTIVE]: 'Carteira não liberada para esta operação no momento.',
  [ErrorCodes.INVALID_AMOUNT]: 'Valor fora do limite permitido.',
  [ErrorCodes.LEDGER_REJECTED]: 'A operação foi recusada. Tente novamente.',
  [ErrorCodes.INSUFFICIENT_BALANCE]: 'Saldo insuficiente para esta transferência.',
  [ErrorCodes.SELF_TRANSFER_NOT_ALLOWED]: 'Você não pode transferir para você mesmo.',
  [ErrorCodes.RECIPIENT_NOT_FOUND]: 'Não encontramos essa pessoa. Busque de novo.',
  [ErrorCodes.LEDGER_UNAVAILABLE]: 'Saldo indisponível no momento. Tente de novo em instantes.',
  [ErrorCodes.REVERSAL_NOT_COVERED]: 'Não dá para estornar: o valor já foi usado.',
  [ErrorCodes.OPERATION_ALREADY_REVERSED]: 'Esta operação já foi estornada.',
  [ErrorCodes.OPERATION_NOT_REVERSIBLE]: 'Esta operação não pode ser estornada.',
  [ErrorCodes.OPERATION_NOT_FOUND]: 'Operação não encontrada.',
};

export const GENERIC_ERROR_MESSAGE = 'Algo deu errado. Tente novamente.';

/** UX message for an API error code. */
export function messageFor(code: string | undefined): string {
  return (code && MESSAGES[code as ErrorCode]) || GENERIC_ERROR_MESSAGE;
}
