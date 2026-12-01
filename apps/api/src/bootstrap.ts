import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { AppConfig } from './shared/infra/config/AppConfig.js';

const TRACE_HEADER = 'x-trace-id';
const TRACE_ID = /^[\w-]{8,64}$/;

const LOG_LEVELS: Record<string, LogLevel[]> = {
  debug: ['debug', 'log', 'warn', 'error', 'fatal'],
  info: ['log', 'warn', 'error', 'fatal'],
  warn: ['warn', 'error', 'fatal'],
  error: ['error', 'fatal'],
};

/** Builds the app without listening. Shared by main.ts and the e2e tests. */
export async function createApp(): Promise<NestFastifyApplication> {
  const config = AppConfig.fromEnv(process.env);
  const adapter = new FastifyAdapter({
    trustProxy: config.trustProxy,
    // Reuse a well-formed trace id from the caller (BFF), otherwise generate one.
    genReqId: (req: IncomingMessage) => {
      const incoming = req.headers[TRACE_HEADER];
      return typeof incoming === 'string' && TRACE_ID.test(incoming) ? incoming : randomUUID();
    },
    bodyLimit: 64 * 1024,
  });
  adapter.getInstance().addHook('onSend', async (request, reply) => {
    void reply.header(TRACE_HEADER, request.id);
  });

  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, {
    logger: LOG_LEVELS[config.logLevel] ?? LOG_LEVELS.info,
  });
  app.enableShutdownHooks();
  return app;
}
