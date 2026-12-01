import { Logger as NestLogger } from '@nestjs/common';
import type { Logger } from '@gac/core';

/** Adapts the core Logger port to Nest's logger. */
export class NestLoggerAdapter implements Logger {
  private readonly logger = new NestLogger('App');

  info(message: string, context?: Record<string, unknown>): void {
    this.logger.log(context ? { msg: message, ...context } : message);
  }

  warn(message: string, context?: Record<string, unknown>): void {
    this.logger.warn(context ? { msg: message, ...context } : message);
  }

  error(message: string, context?: Record<string, unknown>): void {
    this.logger.error(context ? { msg: message, ...context } : message);
  }
}
