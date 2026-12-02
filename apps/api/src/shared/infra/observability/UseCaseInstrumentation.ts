import type { FactoryProvider, InjectionToken, Type } from '@nestjs/common';
import { DomainException, HttpException, type UseCase } from '@gac/core';
import { SpanStatusCode, trace } from '@opentelemetry/api';
import type { Metrics } from './Metrics.js';
import type { RootLogger } from './logger.js';
import { redact } from './redact.js';

export const INSTRUMENTED = Symbol('INSTRUMENTED');

const tracer = trace.getTracer('gac-finance-api/usecase');

type Outcome = { outcome: string; level: 'info' | 'warn' | 'error' };

/** "ok", the error code the client gets back, or "unexpected" for errors nobody planned for. */
export function outcomeOf(error?: unknown): Outcome {
  if (error === undefined) return { outcome: 'ok', level: 'info' };
  if (error instanceof DomainException) return { outcome: error.code, level: error.statusCode >= 500 ? 'error' : 'warn' };
  if (error instanceof HttpException) return { outcome: error.errors[0]?.code ?? 'HTTP_ERROR', level: error.statusCode >= 500 ? 'error' : 'warn' };
  return { outcome: 'unexpected', level: 'error' };
}

/**
 * Decorates use cases at wiring time, so the app layer stays free of logging and frameworks. Each execution
 * becomes a span, a log line (input without secrets, outcome, duration) and a point in usecase_duration_seconds.
 */
export class UseCaseInstrumentation {
  constructor(
    private readonly logger: RootLogger,
    private readonly metrics: Metrics,
  ) {}

  /** Wraps `execute` in place: the instance keeps its type and any other method. */
  decorate<T extends UseCase<unknown, unknown>>(name: string, useCase: T): T {
    const execute = useCase.execute.bind(useCase);
    useCase.execute = (input: unknown) => this.run(name, input, () => execute(input));
    Object.defineProperty(useCase, INSTRUMENTED, { value: name });
    return useCase;
  }

  private run<O>(name: string, input: unknown, execute: () => Promise<O>): Promise<O> {
    return tracer.startActiveSpan(`usecase ${name}`, { attributes: { 'usecase.name': name } }, async (span) => {
      const started = performance.now();
      let error: unknown;
      try {
        return await execute();
      } catch (thrown) {
        error = thrown;
        throw thrown;
      } finally {
        const durationMs = Math.round((performance.now() - started) * 10) / 10;
        const { outcome, level } = outcomeOf(error);
        this.metrics.useCaseDuration.observe({ usecase: name, outcome }, durationMs / 1000);

        span.setAttribute('usecase.outcome', outcome);
        if (level === 'error') {
          span.recordException(error instanceof Error ? error : String(error));
          span.setStatus({ code: SpanStatusCode.ERROR, message: outcome });
        }
        span.end();

        const fields = { usecase: name, outcome, durationMs, input: redact(propsOf(input)), ...(level === 'error' ? { err: error } : {}) };
        this.logger[level](fields, outcome === 'ok' ? `${name} completed` : `${name} failed: ${outcome}`);
      }
    });
  }
}

/** Request DTOs keep their fields in `props`. */
function propsOf(input: unknown): unknown {
  return input !== null && typeof input === 'object' && 'props' in input ? (input as { props: unknown }).props : input;
}

/**
 * Provider for a use case built by `factory` and decorated with instrumentation. Use it for every use case:
 * an e2e test fails when one is registered without it.
 */
export function instrumentedUseCase<T extends UseCase<never, unknown>>(
  token: Type<T>,
  factory: (...deps: never[]) => T,
  inject: InjectionToken[] = [],
): FactoryProvider<T> {
  const build = factory as unknown as (...deps: unknown[]) => UseCase<unknown, unknown>;
  return {
    provide: token,
    useFactory: (instrumentation: UseCaseInstrumentation, ...deps: unknown[]) => instrumentation.decorate(token.name, build(...deps)) as unknown as T,
    inject: [UseCaseInstrumentation, ...inject],
  };
}
