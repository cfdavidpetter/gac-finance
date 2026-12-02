import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import type { TokenSetResponse, UserResponse } from '@gac/contracts';
import { Public } from '../../../../shared/infra/auth/decorators.js';
import { RateLimit } from '../../../../shared/infra/rate-limit/RateLimitGuard.js';
import { RefreshSessionRequest, SignInRequest, SignOutRequest, SignUpRequest } from '../../app/dtos/inputs.js';
import { RefreshSessionUseCase } from '../../app/usecases/RefreshSessionUseCase.js';
import { SignInUseCase } from '../../app/usecases/SignInUseCase.js';
import { SignOutUseCase } from '../../app/usecases/SignOutUseCase.js';
import { SignUpUseCase } from '../../app/usecases/SignUpUseCase.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly signUpUseCase: SignUpUseCase,
    private readonly signInUseCase: SignInUseCase,
    private readonly refreshSessionUseCase: RefreshSessionUseCase,
    private readonly signOutUseCase: SignOutUseCase,
  ) {}

  @Public()
  @RateLimit('signup')
  @Post('signup')
  @HttpCode(201)
  signUp(@Body() body: unknown): Promise<UserResponse> {
    return this.signUpUseCase.execute(new SignUpRequest(body));
  }

  @Public()
  @RateLimit('signin')
  @Post('signin')
  @HttpCode(200)
  signIn(@Body() body: unknown): Promise<TokenSetResponse> {
    return this.signInUseCase.execute(new SignInRequest(body));
  }

  @Public()
  @RateLimit('refresh')
  @Post('refresh')
  @HttpCode(200)
  refreshSession(@Body() body: unknown): Promise<TokenSetResponse> {
    return this.refreshSessionUseCase.execute(new RefreshSessionRequest(body));
  }

  /** Authenticated: only a signed-in caller can end a session. */
  @Post('signout')
  @HttpCode(204)
  async signOut(@Body() body: unknown): Promise<void> {
    await this.signOutUseCase.execute(new SignOutRequest(body));
  }
}
