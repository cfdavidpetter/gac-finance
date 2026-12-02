import { Body, Controller, Get, Headers, Post, Res } from '@nestjs/common';
import type { ActivityResponse, OperationResponse, WalletResponse } from '@gac/contracts';
import type { FastifyReply } from 'fastify';
import type { AuthUser } from '../../../../shared/infra/auth/AuthUser.js';
import { CurrentUser } from '../../../../shared/infra/auth/decorators.js';
import { DepositRequest, GetWalletRequest, ListActivityRequest, TransferRequest } from '../../app/dtos/inputs.js';
import { DepositUseCase } from '../../app/usecases/DepositUseCase.js';
import { GetWalletUseCase } from '../../app/usecases/GetWalletUseCase.js';
import { ListActivityUseCase } from '../../app/usecases/ListActivityUseCase.js';
import { TransferUseCase } from '../../app/usecases/TransferUseCase.js';

/** The caller's own wallet: always resolved from the token, never from the URL. */
@Controller('wallet')
export class WalletController {
  constructor(
    private readonly getWallet: GetWalletUseCase,
    private readonly deposit: DepositUseCase,
    private readonly transfer: TransferUseCase,
    private readonly listActivity: ListActivityUseCase,
  ) {}

  @Get()
  get(@CurrentUser() user: AuthUser): Promise<WalletResponse> {
    return this.getWallet.execute(new GetWalletRequest({ userId: user.id }));
  }

  @Get('activity')
  activity(@CurrentUser() user: AuthUser): Promise<ActivityResponse> {
    return this.listActivity.execute(new ListActivityRequest({ userId: user.id }));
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
    return respond(reply, operation);
  }

  /** Same status codes as deposits. */
  @Post('transfers')
  async createTransfer(
    @CurrentUser() user: AuthUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<OperationResponse> {
    const { recipientId, amountCents, description } = (body ?? {}) as Record<string, unknown>;
    const operation = await this.transfer.execute(
      new TransferRequest({ userId: user.id, idempotencyKey, recipientId, amountCents, description }),
    );
    return respond(reply, operation);
  }
}

function respond(reply: FastifyReply, operation: OperationResponse): OperationResponse {
  void reply.status(operation.status === 'PENDING' ? 202 : 201);
  return operation;
}
