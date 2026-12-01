import { Body, Controller, Get, Headers, Post, Res } from '@nestjs/common';
import type { OperationResponse, WalletResponse } from '@gac/contracts';
import type { FastifyReply } from 'fastify';
import type { AuthUser } from '../../../../shared/infra/auth/AuthUser.js';
import { CurrentUser } from '../../../../shared/infra/auth/decorators.js';
import { DepositRequest, GetWalletRequest } from '../../app/dtos/inputs.js';
import { DepositUseCase } from '../../app/usecases/DepositUseCase.js';
import { GetWalletUseCase } from '../../app/usecases/GetWalletUseCase.js';

/** The caller's own wallet: always resolved from the token, never from the URL. */
@Controller('wallet')
export class WalletController {
  constructor(
    private readonly getWallet: GetWalletUseCase,
    private readonly deposit: DepositUseCase,
  ) {}

  @Get()
  get(@CurrentUser() user: AuthUser): Promise<WalletResponse> {
    return this.getWallet.execute(new GetWalletRequest({ userId: user.id }));
  }

  /** 201 when the ledger confirmed it, 202 when the outcome is still pending (retry with the same key). */
  @Post('deposits')
  async createDeposit(
    @CurrentUser() user: AuthUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<OperationResponse> {
    const amountCents = (body as { amountCents?: unknown } | null)?.amountCents;
    const operation = await this.deposit.execute(new DepositRequest({ userId: user.id, idempotencyKey, amountCents }));
    void reply.status(operation.status === 'PENDING' ? 202 : 201);
    return operation;
  }
}
