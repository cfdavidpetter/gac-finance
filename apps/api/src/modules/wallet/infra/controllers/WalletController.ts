import { Body, Controller, Get, Headers, Param, Post, Query, Res } from '@nestjs/common';
import type { ActivityResponse, OperationResponse, StatementResponse, WalletResponse } from '@gac/contracts';
import type { FastifyReply } from 'fastify';
import type { AuthUser } from '../../../../shared/infra/auth/AuthUser.js';
import { CurrentUser } from '../../../../shared/infra/auth/decorators.js';
import {
  DepositRequest,
  ExportStatementRequest,
  GetWalletRequest,
  ListActivityRequest,
  ReverseOperationRequest,
  StatementRequest,
  TransferRequest,
} from '../../app/dtos/inputs.js';
import { DepositUseCase } from '../../app/usecases/DepositUseCase.js';
import { ExportStatementUseCase } from '../../app/usecases/ExportStatementUseCase.js';
import { GetStatementUseCase } from '../../app/usecases/GetStatementUseCase.js';
import { GetWalletUseCase } from '../../app/usecases/GetWalletUseCase.js';
import { ListActivityUseCase } from '../../app/usecases/ListActivityUseCase.js';
import { ReverseOperationUseCase } from '../../app/usecases/ReverseOperationUseCase.js';
import { TransferUseCase } from '../../app/usecases/TransferUseCase.js';
import { respond } from './respond.js';

/** The caller's own wallet: always resolved from the token, never from the URL. */
@Controller('wallet')
export class WalletController {
  constructor(
    private readonly getWallet: GetWalletUseCase,
    private readonly deposit: DepositUseCase,
    private readonly transfer: TransferUseCase,
    private readonly listActivity: ListActivityUseCase,
    private readonly reverse: ReverseOperationUseCase,
    private readonly statement: GetStatementUseCase,
    private readonly exportStatement: ExportStatementUseCase,
  ) {}

  @Get()
  get(@CurrentUser() user: AuthUser): Promise<WalletResponse> {
    return this.getWallet.execute(new GetWalletRequest({ userId: user.id }));
  }

  @Get('activity')
  activity(@CurrentUser() user: AuthUser): Promise<ActivityResponse> {
    return this.listActivity.execute(new ListActivityRequest({ userId: user.id }));
  }

  /** One page of a period (`from`, `to` as YYYY-MM-DD; default the last 30 days); the next with `cursor`. */
  @Get('statement')
  getStatement(@CurrentUser() user: AuthUser, @Query() query: Record<string, unknown>): Promise<StatementResponse> {
    return this.statement.execute(new StatementRequest({ userId: user.id, from: query.from, to: query.to, cursor: query.cursor }));
  }

  /** The whole period as a CSV download. */
  @Get('statement/export')
  async getStatementCsv(
    @CurrentUser() user: AuthUser,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<string> {
    const file = await this.exportStatement.execute(new ExportStatementRequest({ userId: user.id, from: query.from, to: query.to }));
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

  /** Gives back a deposit or transfer the caller made. Same status codes as deposits. */
  @Post('operations/:id/reversal')
  async createReversal(
    @CurrentUser() user: AuthUser,
    @Param('id') operationId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<OperationResponse> {
    const operation = await this.reverse.execute(new ReverseOperationRequest({ userId: user.id, idempotencyKey, operationId }));
    return respond(reply, operation);
  }
}
