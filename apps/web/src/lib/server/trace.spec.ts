import { describe, expect, it } from 'vitest';
import { newTraceId, traceparentFor } from './trace';

describe('newTraceId', () => {
  it('is 32 hex characters and different every time', () => {
    const a = newTraceId();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(newTraceId()).not.toBe(a);
  });
});

describe('traceparentFor', () => {
  it('carries the trace id with a new parent span, sampled', () => {
    expect(traceparentFor('4bf92f3577b34da6a3ce929d0e0e4736')).toMatch(/^00-4bf92f3577b34da6a3ce929d0e0e4736-[0-9a-f]{16}-01$/);
  });

  it('accepts a UUID, dropping the dashes', () => {
    expect(traceparentFor('4BF92F35-77B3-4DA6-A3CE-929D0E0E4736')).toMatch(/^00-4bf92f3577b34da6a3ce929d0e0e4736-/);
  });

  it.each(['trace-abc-123', '00000000000000000000000000000000', ''])('has none for %j', (id) => {
    expect(traceparentFor(id)).toBeNull();
  });
});
