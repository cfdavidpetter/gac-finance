import { Controller, Get } from '@nestjs/common';
import type { UserResponse } from '@gac/contracts';
import type { AuthUser } from '../../../../shared/infra/auth/AuthUser.js';
import { CurrentUser } from '../../../../shared/infra/auth/decorators.js';
import { GetMeRequest } from '../../app/dtos/inputs.js';
import { GetMeUseCase } from '../../app/usecases/GetMeUseCase.js';

@Controller('me')
export class MeController {
  constructor(private readonly getMeUseCase: GetMeUseCase) {}

  @Get()
  getMe(@CurrentUser() user: AuthUser): Promise<UserResponse> {
    return this.getMeUseCase.execute(new GetMeRequest({ userId: user.id }));
  }
}
