import { BadRequestException, DomainException, RequestDto, type UseCase } from '@gac/core';
import { SpanStatusCode } from '@opentelemetry/api';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { LogCapture } from '../../../../test/logs.js';
import { type FinishedSpans, installTestTracing } from '../../../../test/tracing.js';
import { Metrics } from './Metrics.js';
import { INSTRUMENTED, instrumentedUseCase, outcomeOf, UseCaseInstrumentation } from './UseCaseInstrumentation.js';
import { createRootLogger } from './logger.js';

const SignInSchema = z.object({ email: z.string(), password: z.string() });
class SignInRequest extends RequestDto<z.infer<typeof SignInSchema>> {
  constructor(input: unknown) {
    super(input, SignInSchema);
  }
}

class SignInUseCase implements UseCase<SignInRequest, { ok: boolean }> {
  failWith: unknown;
  calls = 0;

  async execute(_request: SignInRequest): Promise<{ ok: boolean }> {
    this.calls++;
    if (this.failWith) throw this.failWith;
    return { ok: true };
  }

  helper(): string {
    return 'still here';
  }
}

describe('UseCaseInstrumentation', () => {
  let spans: FinishedSpans;
  let logs: LogCapture;
  let metrics: Metrics;
  let useCase: SignInUseCase;

  beforeAll(() => {
    spans = installTestTracing();
  });

  beforeEach(() => {
    spans.reset();
    logs = new LogCapture();
    metrics = new Metrics();
    useCase = new UseCaseInstrumentation(createRootLogger('info', logs), metrics).decorate('SignInUseCase', new SignInUseCase());
  });

  const request = () => new SignInRequest({ email: 'maria@gac.dev', password: 'Secret123' });

  async function countOf(outcome: string): Promise<string | undefined> {
    const text = await metrics.render();
    return new RegExp(`usecase_duration_seconds_count\\{usecase="SignInUseCase",outcome="${outcome}"\\} (\\d+)`).exec(text)?.[1];
  }

  it('returns the result and logs the run with its input, without secrets', async () => {
    await expect(useCase.execute(request())).resolves.toEqual({ ok: true });

    expect(logs.lines).toHaveLength(1);
    expect(logs.lines[0]).toMatchObject({
      level: 'info',
      msg: 'SignInUseCase completed',
      usecase: 'SignInUseCase',
      outcome: 'ok',
      input: { email: 'ma•••@gac.dev' },
    });
    expect(logs.lines[0]!.durationMs).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(logs.lines[0])).not.toContain('Secret123');
    expect(await countOf('ok')).toBe('1');
  });

  it('opens a span the log line points to', async () => {
    await useCase.execute(request());

    const [span] = spans.getFinishedSpans();
    expect(span!.name).toBe('usecase SignInUseCase');
    expect(span!.attributes).toMatchObject({ 'usecase.name': 'SignInUseCase', 'usecase.outcome': 'ok' });
    expect(logs.lines[0]).toMatchObject({ trace_id: span!.spanContext().traceId, span_id: span!.spanContext().spanId });
  });

  it('records a business refusal by its code, as a warning, and rethrows the same error', async () => {
    const refusal = new DomainException('INSUFFICIENT_BALANCE', 'not enough', 422);
    useCase.failWith = refusal;

    await expect(useCase.execute(request())).rejects.toBe(refusal);

    expect(logs.lines[0]).toMatchObject({ level: 'warn', msg: 'SignInUseCase failed: INSUFFICIENT_BALANCE', outcome: 'INSUFFICIENT_BALANCE' });
    expect(logs.lines[0]!.err).toBeUndefined();
    expect(spans.getFinishedSpans()[0]!.status.code).toBe(SpanStatusCode.UNSET);
    expect(await countOf('INSUFFICIENT_BALANCE')).toBe('1');
  });

  it('records an unexpected error as an error, with the stack, and marks the span failed', async () => {
    const crash = new Error('connection reset');
    useCase.failWith = crash;

    await expect(useCase.execute(request())).rejects.toBe(crash);

    expect(logs.lines[0]).toMatchObject({ level: 'error', outcome: 'unexpected', err: { message: 'connection reset' } });
    expect(logs.lines[0]!.err.stack).toContain('connection reset');
    const [span] = spans.getFinishedSpans();
    expect(span!.status).toEqual({ code: SpanStatusCode.ERROR, message: 'unexpected' });
    expect(span!.events.map((e) => e.name)).toContain('exception');
    expect(await countOf('unexpected')).toBe('1');
  });

  it('keeps the instance: other methods work and it is marked as instrumented', () => {
    expect(useCase.helper()).toBe('still here');
    expect((useCase as unknown as Record<symbol, string>)[INSTRUMENTED]).toBe('SignInUseCase');
  });

  it('builds a Nest provider that decorates what the factory returns', () => {
    const provider = instrumentedUseCase(SignInUseCase, (extra: string) => Object.assign(new SignInUseCase(), { extra }), ['EXTRA']);
    const instrumentation = new UseCaseInstrumentation(createRootLogger('info', logs), metrics);

    const instance = provider.useFactory(instrumentation, 'dep') as SignInUseCase & { extra: string };

    expect(provider.provide).toBe(SignInUseCase);
    expect(provider.inject).toEqual([UseCaseInstrumentation, 'EXTRA']);
    expect(instance.extra).toBe('dep');
    expect((instance as unknown as Record<symbol, string>)[INSTRUMENTED]).toBe('SignInUseCase');
  });
});

describe('outcomeOf', () => {
  it.each([
    [undefined, 'ok', 'info'],
    [new DomainException('SELF_TRANSFER_NOT_ALLOWED', 'x', 422), 'SELF_TRANSFER_NOT_ALLOWED', 'warn'],
    [new DomainException('LEDGER_REJECTED', 'x', 502), 'LEDGER_REJECTED', 'error'],
    [new BadRequestException([{ code: 'VALIDATION_ERROR', message: 'x' }]), 'VALIDATION_ERROR', 'warn'],
    [new TypeError('x is undefined'), 'unexpected', 'error'],
    ['a string', 'unexpected', 'error'],
  ])('%s -> %s (%s)', (error, outcome, level) => {
    expect(outcomeOf(error)).toEqual({ outcome, level });
  });
});
