import { Global, Module } from '@nestjs/common';
import { CLOCK } from '@gac/core';
import { SystemClock } from './clock/SystemClock.js';
import { AppConfig } from './config/AppConfig.js';
import { FetchHttpClient, HttpClient } from './http/HttpClient.js';

/** Cross-cutting providers available to every module. */
@Global()
@Module({
  providers: [
    { provide: AppConfig, useFactory: () => AppConfig.fromEnv(process.env) },
    { provide: CLOCK, useClass: SystemClock },
    { provide: HttpClient, useClass: FetchHttpClient },
  ],
  exports: [AppConfig, CLOCK, HttpClient],
})
export class SharedModule {}
