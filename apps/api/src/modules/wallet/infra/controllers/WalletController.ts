import { Body, Controller, Get, Headers, Param, Post, Query, Res } from '@nestjs/common';
import type { ActivityResponse, OperationResponse, StatementResponse, WalletResponse } from '@gac/contracts';
import type { FastifyReply } from 'fastify';
import type { AuthUser } from '../../../../shared/infra/auth/AuthUser.js';
import { CurrentUser } from '../../../../shared/infra/auth/decorators.js';
import {
  DepositRequest,
  ExportStatementRequest,
  GetStatementRequest,
  GetWalletRequest,
  ListActivityRequest,
  ReverseOperationRequest,
  TransferRequest,
} from '../../app/dtos/inputs.js';
import { DepositUseCase } from '../../app/usecases/DepositUseCase.js';
import { ExportStatementUseCase } from '../../app/usecases/ExportStatementUseCase.js';
import { GetStatementUseCase } from '../../app/usecases/GetStatementUseCase.js';
import { GetWalletUseCase } from '../../app/usecases/GetWalletUseCase.js';
import { ListActivityUseCase } from '../../app/usecases/ListActivityUseCase.js';
import { ReverseOperationUseCase } from '../../app/usecases/ReverseOperationUseCase.js';
import { TransferUseCase } from '../../app/usecases/TransferUseCase.js';
import { replyWithOperation } from './operationReply.js';

/** The caller's own wallet: always resolved from the token, never from the URL. */
@Controller('wallet')
export class WalletController {
  constructor(
    private readonly getWalletUseCase: GetWalletUseCase,
    private readonly depositUseCase: DepositUseCase,
    private readonly transferUseCase: TransferUseCase,
    private readonly listActivityUseCase: ListActivityUseCase,
    private readonly reverseOperationUseCase: ReverseOperationUseCase,
    private readonly getStatementUseCase: GetStatementUseCase,
    private readonly exportStatementUseCase: ExportStatementUseCase,
  ) {}

  @Get()
  getWallet(@CurrentUser() user: AuthUser): Promise<WalletResponse> {
    return this.getWalletUseCase.execute(new GetWalletRequest({ userId: user.id }));
  }

  @Get('activity')
  listActivity(@CurrentUser() user: AuthUser): Promise<ActivityResponse> {
    return this.listActivityUseCase.execute(new ListActivityRequest({ userId: user.id }));
  }

  /** One page of a period (`from`, `to` as YYYY-MM-DD; default the last 30 days); the next with `cursor`. */
  @Get('statement')
  getStatement(
    @CurrentUser() user: AuthUser,
    @Query('from') from: unknown,
    @Query('to') to: unknown,
    @Query('cursor') cursor: unknown,
  ): Promise<StatementResponse> {
    return this.getStatementUseCase.execute(new GetStatementRequest({ userId: user.id, from, to, cursor }));
  }

  /** The whole period as a CSV download. */
  @Get('statement/export')
  async exportStatement(
    @CurrentUser() user: AuthUser,
    @Query('from') from: unknown,
    @Query('to') to: unknown,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<string> {
    const file = await this.exportStatementUseCase.execute(new ExportStatementRequest({ userId: user.id, from, to }));
    void reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="${file.filename}"`)
      .header('cache-control', 'no-store');
    return file.content;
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
    const operation = await this.depositUseCase.execute(new DepositRequest({ userId: user.id, idempotencyKey, amountCents }));
    return replyWithOperation(reply, operation);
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
    const operation = await this.transferUseCase.execute(
      new TransferRequest({ userId: user.id, idempotencyKey, recipientId, amountCents, description }),
    );
    return replyWithOperation(reply, operation);
  }

  /** Gives back a deposit or transfer the caller made. Same status codes as deposits. */
  @Post('operations/:id/reversal')
  async createReversal(
    @CurrentUser() user: AuthUser,
    @Param('id') operationId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<OperationResponse> {
    const operation = await this.reverseOperationUseCase.execute(new ReverseOperationRequest({ userId: user.id, idempotencyKey, operationId }));
    return replyWithOperation(reply, operation);
  }
}
