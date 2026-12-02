import { trace } from '@opentelemetry/api';
import { beforeAll, describe, expect, it } from 'vitest';
import { installTestTracing } from '../../../../test/tracing.js';
import { currentTrace, requestContext } from './RequestContext.js';

describe('requestContext', () => {
  beforeAll(() => {
    installTestTracing();
  });

  it('keeps each flow apart, even when they interleave', async () => {
    const seen: (string | undefined)[] = [];
    const flow = (traceId: string, userId: string, wait: number) =>
      requestContext.run({ traceId }, async () => {
        await new Promise((r) => setTimeout(r, wait));
        requestContext.setUser(userId);
        await new Promise((r) => setTimeout(r, wait));
        seen.push(`${requestContext.get()?.traceId}:${requestContext.get()?.userId}`);
      });

    await Promise.all([flow('t1', 'u1', 15), flow('t2', 'u2', 5)]);

    expect(seen.sort()).toEqual(['t1:u1', 't2:u2']);
  });

  it('ignores setUser outside a flow', () => {
    expect(() => requestContext.setUser('u1')).not.toThrow();
    expect(requestContext.get()).toBeUndefined();
  });

  it('prefers the active span, then the flow trace id, then nothing', () => {
    expect(currentTrace()).toEqual({});
    requestContext.run({ traceId: 'from-request' }, () => {
      expect(currentTrace()).toEqual({ traceId: 'from-request' });
      trace.getTracer('test').startActiveSpan('work', (span) => {
        expect(currentTrace()).toEqual({ traceId: span.spanContext().traceId, spanId: span.spanContext().spanId });
        span.end();
      });
    });
  });
});
