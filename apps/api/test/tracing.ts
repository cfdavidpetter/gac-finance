import { context, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { type ReadableSpan, type SpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';

/** Keeps every span as it ends (the SDK's own processors export asynchronously). */
export class FinishedSpans implements SpanProcessor {
  private spans: ReadableSpan[] = [];

  onStart(): void {}

  onEnd(span: ReadableSpan): void {
    this.spans.push(span);
  }

  getFinishedSpans(): ReadableSpan[] {
    return [...this.spans];
  }

  reset(): void {
    this.spans = [];
  }

  async forceFlush(): Promise<void> {}

  async shutdown(): Promise<void> {}
}

// The OpenTelemetry globals outlive a test file (they sit on globalThis), and can be registered only once.
const KEY = Symbol.for('gac.test.finishedSpans');
const globals = globalThis as unknown as Record<symbol, FinishedSpans | undefined>;

/** Real tracing with spans kept in memory, as the SDK would set it up (context, propagator, provider). */
export function installTestTracing(): FinishedSpans {
  const existing = globals[KEY];
  if (existing) return existing;

  const spans = new FinishedSpans();
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [spans] }));
  globals[KEY] = spans;
  return spans;
}
