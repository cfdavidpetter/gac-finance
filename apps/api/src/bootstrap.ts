import { randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { trace } from '@opentelemetry/api';
import { AppModule } from './app.module.js';
import { AppConfig } from './shared/infra/config/AppConfig.js';
import { Metrics } from './shared/infra/observability/Metrics.js';
import { observeHttp } from './shared/infra/observability/httpObservability.js';
import { PinoNestLogger, ROOT_LOGGER, type RootLogger } from './shared/infra/observability/logger.js';
import type { ObservabilityOptions } from './shared/infra/observability/observability.module.js';

const TRACE_HEADER = 'x-trace-id';
const TRACE_ID = /^[\w-]{8,64}$/;

/**
 * The request id is the trace id: the active span's when tracing is on (the BFF's, through traceparent),
 * otherwise a well-formed x-trace-id from the caller, otherwise a new one in the same 32-hex format.
 */
function traceIdFor(req: IncomingMessage): string {
  const span = trace.getActiveSpan()?.spanContext();
  if (span && trace.isSpanContextValid(span)) return span.traceId;
  const incoming = req.headers[TRACE_HEADER];
  return typeof incoming === 'string' && TRACE_ID.test(incoming) ? incoming : randomBytes(16).toString('hex');
}

/** Builds the app without listening. Shared by main.ts and the e2e tests. */
export async function createApp(options: ObservabilityOptions = {}): Promise<NestFastifyApplication> {
  const config = AppConfig.fromEnv(process.env);
  const adapter = new FastifyAdapter({ trustProxy: config.trustProxy, genReqId: traceIdFor, bodyLimit: 64 * 1024 });
  adapter.getInstance().addHook('onSend', async (request, reply) => {
    void reply.header(TRACE_HEADER, request.id);
  });

  // Boot logs wait in a buffer until the JSON logger is in place.
  const app = await NestFactory.create<NestFastifyApplication>(AppModule.register(options), adapter, { bufferLogs: true });
  const logger = app.get<RootLogger>(ROOT_LOGGER);
  app.useLogger(new PinoNestLogger(logger));
  observeHttp(adapter.getInstance(), logger, app.get(Metrics));
  app.enableShutdownHooks();
  return app;
}
