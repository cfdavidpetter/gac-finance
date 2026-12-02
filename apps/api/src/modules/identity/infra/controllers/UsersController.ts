import { Controller, Get, Query } from '@nestjs/common';
import type { UserSearchResponse } from '@gac/contracts';
import type { AuthUser } from '../../../../shared/infra/auth/AuthUser.js';
import { CurrentUser } from '../../../../shared/infra/auth/decorators.js';
import { RateLimit } from '../../../../shared/infra/rate-limit/RateLimitGuard.js';
import { SearchUsersRequest } from '../../app/dtos/inputs.js';
import { SearchUsersUseCase } from '../../app/usecases/SearchUsersUseCase.js';

@Controller('users')
export class UsersController {
  constructor(private readonly searchUsersUseCase: SearchUsersUseCase) {}

  /** Limited per user, so the search cannot be scripted to list everyone. */
  @RateLimit('userSearch', { per: 'user' })
  @Get('search')
  searchUsers(@CurrentUser() user: AuthUser, @Query('q') query: unknown): Promise<UserSearchResponse> {
    return this.searchUsersUseCase.execute(new SearchUsersRequest({ userId: user.id, query }));
  }
}
