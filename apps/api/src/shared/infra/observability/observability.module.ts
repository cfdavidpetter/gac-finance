import { type DynamicModule, Global, Module } from '@nestjs/common';
import { LOGGER } from '@gac/core';
import type { DestinationStream } from 'pino';
import { AppConfig } from '../config/AppConfig.js';
import { Metrics } from './Metrics.js';
import { MetricsServer } from './MetricsServer.js';
import { UseCaseInstrumentation } from './UseCaseInstrumentation.js';
import { createRootLogger, PinoLogger, ROOT_LOGGER, type RootLogger } from './logger.js';

export type ObservabilityOptions = {
  /** Where log lines go. Defaults to stdout; tests pass a stream to read them. */
  logDestination?: DestinationStream;
};

@Global()
@Module({})
export class ObservabilityModule {
  static forRoot(options: ObservabilityOptions = {}): DynamicModule {
    return {
      module: ObservabilityModule,
      providers: [
        { provide: ROOT_LOGGER, useFactory: (config: AppConfig) => createRootLogger(config.logLevel, options.logDestination), inject: [AppConfig] },
        { provide: LOGGER, useFactory: (root: RootLogger) => new PinoLogger(root), inject: [ROOT_LOGGER] },
        { provide: Metrics, useFactory: () => new Metrics() },
        {
          provide: UseCaseInstrumentation,
          useFactory: (root: RootLogger, metrics: Metrics) => new UseCaseInstrumentation(root, metrics),
          inject: [ROOT_LOGGER, Metrics],
        },
        MetricsServer,
      ],
      exports: [ROOT_LOGGER, LOGGER, Metrics, UseCaseInstrumentation, MetricsServer],
    };
  }
}
