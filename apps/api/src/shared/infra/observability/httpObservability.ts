import { trace } from '@opentelemetry/api';
import type { FastifyInstance } from 'fastify';
import type { Metrics } from './Metrics.js';
import { requestContext } from './RequestContext.js';
import type { RootLogger } from './logger.js';

/** Probes and scrapes would drown the real traffic. */
const QUIET_ROUTES = /^\/health\//;

/**
 * Per request: opens the request context (trace id now, user once authenticated), then writes one access log
 * line and one point in http_server_request_duration_seconds when the response is sent.
 */
export function observeHttp(fastify: FastifyInstance, logger: RootLogger, metrics: Metrics): void {
  fastify.addHook('onRequest', (request, _reply, done) => {
    // The HTTP span only knows the raw URL; the route template groups requests in Tempo.
    const route = request.routeOptions.url;
    if (route) trace.getActiveSpan()?.updateName(`${request.method} ${route}`).setAttribute('http.route', route);
    requestContext.run({ traceId: String(request.id) }, done);
  });

  fastify.addHook('onResponse', (request, reply, done) => {
    // Unmatched URLs share one label, so random paths cannot create new series.
    const route = request.routeOptions.url ?? 'unmatched';
    const durationMs = Math.round(reply.elapsedTime * 10) / 10;
    metrics.httpServerDuration.observe({ method: request.method, route, status_code: String(reply.statusCode) }, durationMs / 1000);

    if (!QUIET_ROUTES.test(route)) {
      const fields = { method: request.method, route, status: reply.statusCode, durationMs, ip: request.ip };
      if (reply.statusCode >= 500) logger.error(fields, 'request failed');
      else logger.info(fields, 'request completed');
    }
    done();
  });
}
