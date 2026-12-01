import { type ArgumentsHost, Catch, type ExceptionFilter, Logger } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { toErrorEnvelope } from './toErrorEnvelope.js';

/** Every error leaves the API as `{ statusCode, traceId, errors: [{ code, message }] }`. */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('GlobalExceptionFilter');

  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    const traceId = String(request.id);
    const { statusCode, errors } = toErrorEnvelope(error);

    if (statusCode >= 500) {
      this.logger.error({ traceId, method: request.method, url: request.url, err: error }, 'unhandled error');
    }

    void reply.status(statusCode).send({ statusCode, traceId, errors });
  }
}
