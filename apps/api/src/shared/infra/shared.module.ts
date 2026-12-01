import { Global, Module } from '@nestjs/common';
import { CLOCK, LOGGER } from '@gac/core';
import { SystemClock } from './clock/SystemClock.js';
import { AppConfig } from './config/AppConfig.js';
import { FetchHttpClient, HttpClient } from './http/HttpClient.js';
import { NestLoggerAdapter } from './logging/NestLoggerAdapter.js';

/** Cross-cutting providers available to every module. */
@Global()
@Module({
  providers: [
    { provide: AppConfig, useFactory: () => AppConfig.fromEnv(process.env) },
    { provide: CLOCK, useClass: SystemClock },
    { provide: LOGGER, useClass: NestLoggerAdapter },
    { provide: HttpClient, useClass: FetchHttpClient },
  ],
  exports: [AppConfig, CLOCK, LOGGER, HttpClient],
})
export class SharedModule {}
