import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { CLOCK, type Clock, LOGGER, type Logger, UNIT_OF_WORK, type UnitOfWork } from '@gac/core';
import { AUTH_USER_RESOLVER } from '../../../shared/infra/auth/AuthUser.js';
import { AppConfig } from '../../../shared/infra/config/AppConfig.js';
import { UnitOfWorkRegistry } from '../../../shared/infra/database/UnitOfWorkRegistry.js';
import { HttpClient } from '../../../shared/infra/http/HttpClient.js';
import type { IdentityProvider } from '../app/ports/IdentityProvider.js';
import { IDENTITY_PROVIDER, USER_REPOSITORY } from '../app/tokens.js';
import { GetMeUseCase } from '../app/usecases/GetMeUseCase.js';
import { RefreshSessionUseCase } from '../app/usecases/RefreshSessionUseCase.js';
import { SearchUsersUseCase } from '../app/usecases/SearchUsersUseCase.js';
import { SignInUseCase } from '../app/usecases/SignInUseCase.js';
import { SignOutUseCase } from '../app/usecases/SignOutUseCase.js';
import { SignUpUseCase } from '../app/usecases/SignUpUseCase.js';
import { User } from '../domain/aggregates/User.js';
import type { UserRepository } from '../domain/repositories/UserRepository.js';
import { UserAuthResolver } from './auth/UserAuthResolver.js';
import { AuthController } from './controllers/AuthController.js';
import { MeController } from './controllers/MeController.js';
import { UsersController } from './controllers/UsersController.js';
import { KyselyUserRepository } from './database/KyselyUserRepository.js';
import { KeycloakAdminClient } from './keycloak/KeycloakAdminClient.js';
import { KeycloakIdentityProvider } from './keycloak/KeycloakIdentityProvider.js';

@Module({
  controllers: [AuthController, MeController, UsersController],
  providers: [
    KyselyUserRepository,
    { provide: USER_REPOSITORY, useExisting: KyselyUserRepository },
    { provide: AUTH_USER_RESOLVER, useFactory: (users: UserRepository) => new UserAuthResolver(users), inject: [USER_REPOSITORY] },
    {
      provide: IDENTITY_PROVIDER,
      useFactory: (http: HttpClient, config: AppConfig) =>
        new KeycloakIdentityProvider(http, new KeycloakAdminClient(http, config.keycloak), config.keycloak),
      inject: [HttpClient, AppConfig],
    },
    {
      provide: SignUpUseCase,
      useFactory: (uow: UnitOfWork, users: UserRepository, identity: IdentityProvider, clock: Clock, logger: Logger) =>
        new SignUpUseCase(uow, users, identity, clock, logger),
      inject: [UNIT_OF_WORK, USER_REPOSITORY, IDENTITY_PROVIDER, CLOCK, LOGGER],
    },
    { provide: SignInUseCase, useFactory: (identity: IdentityProvider) => new SignInUseCase(identity), inject: [IDENTITY_PROVIDER] },
    {
      provide: RefreshSessionUseCase,
      useFactory: (identity: IdentityProvider) => new RefreshSessionUseCase(identity),
      inject: [IDENTITY_PROVIDER],
    },
    { provide: SignOutUseCase, useFactory: (identity: IdentityProvider) => new SignOutUseCase(identity), inject: [IDENTITY_PROVIDER] },
    { provide: GetMeUseCase, useFactory: (users: UserRepository) => new GetMeUseCase(users), inject: [USER_REPOSITORY] },
    { provide: SearchUsersUseCase, useFactory: (users: UserRepository) => new SearchUsersUseCase(users), inject: [USER_REPOSITORY] },
  ],
  exports: [AUTH_USER_RESOLVER],
})
export class IdentityModule implements OnModuleInit {
  constructor(
    private readonly registry: UnitOfWorkRegistry,
    @Inject(KyselyUserRepository) private readonly users: KyselyUserRepository,
  ) {}

  onModuleInit(): void {
    this.registry.register(User, this.users);
  }
}
