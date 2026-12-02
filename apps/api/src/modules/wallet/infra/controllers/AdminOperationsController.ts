import { Body, Controller, Headers, Param, Post, Res } from '@nestjs/common';
import type { OperationResponse } from '@gac/contracts';
import type { FastifyReply } from 'fastify';
import type { AuthUser } from '../../../../shared/infra/auth/AuthUser.js';
import { CurrentUser, RequireRole, Roles } from '../../../../shared/infra/auth/decorators.js';
import { OperatorReverseOperationRequest } from '../../app/dtos/inputs.js';
import { OperatorReverseOperationUseCase } from '../../app/usecases/OperatorReverseOperationUseCase.js';
import { replyWithOperation } from './operationReply.js';

/** Operations of any user, for operators. */
@Controller('admin/operations')
@RequireRole(Roles.WALLET_OPERATOR)
export class AdminOperationsController {
  constructor(private readonly reverseOperationUseCase: OperatorReverseOperationUseCase) {}

  /** Gives back any deposit or transfer, even when that leaves a wallet negative. 201, or 202 while pending. */
  @Post(':id/reversal')
  async createReversal(
    @CurrentUser() operator: AuthUser,
    @Param('id') operationId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<OperationResponse> {
    const reason = (body as { reason?: unknown } | null)?.reason;
    const operation = await this.reverseOperationUseCase.execute(
      new OperatorReverseOperationRequest({ userId: operator.id, idempotencyKey, operationId, reason }),
    );
    return replyWithOperation(reply, operation);
  }
}
