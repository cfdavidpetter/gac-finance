import type { LoggerService } from '@nestjs/common';
import type { Logger } from '@gac/core';
import pino, { type DestinationStream } from 'pino';
import { currentTrace, requestContext } from './RequestContext.js';

export const SERVICE_NAME = 'gac-finance-api';
export const ROOT_LOGGER = Symbol('ROOT_LOGGER');
export type RootLogger = pino.Logger;

/** JSON lines on stdout, each with the trace and the user of the flow that wrote it. */
export function createRootLogger(level: string, destination?: DestinationStream): RootLogger {
  return pino(
    {
      level,
      base: { service: SERVICE_NAME },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      serializers: { err: pino.stdSerializers.err, error: pino.stdSerializers.err },
      redact: { paths: ['*.password', '*.refreshToken', '*.accessToken', '*.authorization', '*.cookie'], remove: true },
      mixin() {
        const { traceId, spanId } = currentTrace();
        const userId = requestContext.get()?.userId;
        return { ...(traceId ? { trace_id: traceId } : {}), ...(spanId ? { span_id: spanId } : {}), ...(userId ? { user_id: userId } : {}) };
      },
    },
    destination,
  );
}

/** The core Logger port on top of the root logger. */
export class PinoLogger implements Logger {
  constructor(private readonly root: RootLogger) {}

  info(message: string, context?: Record<string, unknown>): void {
    this.root.info(context ?? {}, message);
  }

  warn(message: string, context?: Record<string, unknown>): void {
    this.root.warn(context ?? {}, message);
  }

  error(message: string, context?: Record<string, unknown>): void {
    this.root.error(context ?? {}, message);
  }
}

/**
 * Nest's logger on top of the root logger. Nest calls it as (message, ...params) with the class name last;
 * the message may be a string or an object of fields with `msg`.
 */
export class PinoNestLogger implements LoggerService {
  constructor(private readonly root: RootLogger) {}

  log(message: unknown, ...params: unknown[]): void {
    this.write('info', message, params);
  }

  warn(message: unknown, ...params: unknown[]): void {
    this.write('warn', message, params);
  }

  error(message: unknown, ...params: unknown[]): void {
    this.write('error', message, params);
  }

  debug(message: unknown, ...params: unknown[]): void {
    this.write('debug', message, params);
  }

  verbose(message: unknown, ...params: unknown[]): void {
    this.write('trace', message, params);
  }

  fatal(message: unknown, ...params: unknown[]): void {
    this.write('fatal', message, params);
  }

  private write(level: pino.Level, message: unknown, params: unknown[]): void {
    const strings = params.filter((p): p is string => typeof p === 'string');
    const context = strings.length ? strings[strings.length - 1] : undefined;
    // Logger.error(message, stack) puts the stack before the class name.
    const stack = level === 'error' && strings.length > 1 ? strings[0] : undefined;
    const fields = { ...(context ? { context } : {}), ...(stack ? { stack } : {}) };

    if (message instanceof Error) this.root[level]({ ...fields, err: message }, message.message);
    else if (message !== null && typeof message === 'object') {
      const { msg, ...rest } = message as Record<string, unknown>;
      this.root[level]({ ...fields, ...rest }, typeof msg === 'string' ? msg : '');
    } else this.root[level](fields, String(message));
  }
}
