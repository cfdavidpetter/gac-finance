import { type DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { IdentityModule } from './modules/identity/infra/identity.module.js';
import { WalletModule } from './modules/wallet/infra/wallet.module.js';
import { AccessTokenVerifier } from './shared/infra/auth/AccessTokenVerifier.js';
import { JwtAuthGuard } from './shared/infra/auth/JwtAuthGuard.js';
import { AppConfig } from './shared/infra/config/AppConfig.js';
import { DatabaseModule } from './shared/infra/database/database.module.js';
import { HealthController } from './shared/infra/health/HealthController.js';
import { GlobalExceptionFilter } from './shared/infra/http/GlobalExceptionFilter.js';
import { ObservabilityModule, type ObservabilityOptions } from './shared/infra/observability/observability.module.js';
import { OutboxModule } from './shared/infra/outbox/outbox.module.js';
import { RateLimitGuard } from './shared/infra/rate-limit/RateLimitGuard.js';
import { InMemoryRateLimitStore, RateLimitStore } from './shared/infra/rate-limit/RateLimitStore.js';
import { RedisRateLimitStore } from './shared/infra/rate-limit/RedisRateLimitStore.js';
import { SharedModule } from './shared/infra/shared.module.js';

@Module({
  imports: [SharedModule, DatabaseModule, OutboxModule, IdentityModule, WalletModule],
  controllers: [HealthController],
  providers: [
    { provide: AccessTokenVerifier, useFactory: (config: AppConfig) => AccessTokenVerifier.forKeycloak(config.keycloak), inject: [AppConfig] },
    {
      provide: RateLimitStore,
      useFactory: (config: AppConfig) => (config.redisUrl ? RedisRateLimitStore.fromUrl(config.redisUrl) : new InMemoryRateLimitStore()),
      inject: [AppConfig],
    },
    // Global guards run in this order. Public routes pass the auth guard untouched, so their limit still
    // applies before any Keycloak call; on private routes the limit can count per user.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
  ],
})
export class AppModule {
  static register(options: ObservabilityOptions = {}): DynamicModule {
    return { module: AppModule, imports: [ObservabilityModule.forRoot(options)] };
  }
}
