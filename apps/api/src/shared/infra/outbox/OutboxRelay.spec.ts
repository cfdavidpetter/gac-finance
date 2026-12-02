import type { EventHandler, PublishedEvent } from '@gac/core';
import { context, propagation, SpanStatusCode, trace } from '@opentelemetry/api';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventHandlerRegistry } from './EventHandlerRegistry.js';
import { installTestTracing } from '../../../../test/tracing.js';
import { Metrics } from '../observability/Metrics.js';
import { requestContext } from '../observability/RequestContext.js';
import { InProcessEventPublisher } from './EventPublisher.js';
import { backoffMs, type ClaimedEvent, OutboxRelay, type OutboxStore } from './OutboxRelay.js';

const NOW = new Date('2026-12-01T12:00:00Z');

/** Outbox rows in memory: claim honours available_at and the lease like the SQL version. */
class FakeStore implements OutboxStore {
  rows: (ClaimedEvent & { availableAt: Date; publishedAt: Date | null; lastError: string | null })[] = [];

  add(type: string, payload: unknown, occurredOn = NOW) {
    this.rows.push({ id: `e${this.rows.length + 1}`, type, payload, occurredOn, attempts: 0, availableAt: NOW, publishedAt: null, lastError: null });
  }

  async claim(limit: number, now: Date, leaseUntil: Date): Promise<ClaimedEvent[]> {
    const due = this.rows.filter((r) => !r.publishedAt && r.availableAt <= now).slice(0, limit);
    for (const r of due) {
      r.attempts += 1;
      r.availableAt = leaseUntil;
    }
    return due.map(({ id, type, payload, occurredOn, attempts, traceContext }) => ({ id, type, payload, occurredOn, attempts, traceContext }));
  }

  async markPublished(id: string, now: Date) {
    const row = this.rows.find((r) => r.id === id)!;
    row.publishedAt = now;
    row.lastError = null;
  }

  async markFailed(id: string, error: string, retryAt: Date) {
    const row = this.rows.find((r) => r.id === id)!;
    row.lastError = error;
    row.availableAt = retryAt;
  }
}

function handler(eventType: string, impl: (e: PublishedEvent) => Promise<void> = async () => undefined): EventHandler & { handle: ReturnType<typeof vi.fn> } {
  return { eventType, handle: vi.fn(impl) };
}

describe('OutboxRelay', () => {
  let store: FakeStore;
  let registry: EventHandlerRegistry;
  let now: Date;
  let relay: OutboxRelay;

  beforeEach(() => {
    store = new FakeStore();
    registry = new EventHandlerRegistry();
    now = NOW;
    relay = new OutboxRelay(store, new InProcessEventPublisher(registry), { now: () => now }, { pollIntervalMs: 1000, batchSize: 10, leaseMs: 60_000 }, new Metrics());
  });

  it('delivers due events to their handlers and marks them published', async () => {
    const onRegistered = handler('identity.user_registered');
    registry.register(onRegistered);
    store.add('identity.user_registered', { userId: 'u1' });

    expect(await relay.runOnce()).toBe(1);

    expect(onRegistered.handle).toHaveBeenCalledWith(expect.objectContaining({ id: 'e1', payload: { userId: 'u1' } }));
    expect(store.rows[0]).toMatchObject({ publishedAt: NOW, attempts: 1, lastError: null });
  });

  it('marks events without handlers as published', async () => {
    store.add('nobody.listens', {});
    await relay.runOnce();
    expect(store.rows[0]?.publishedAt).toEqual(NOW);
  });

  it('on failure keeps the event, records the error and retries it after a growing backoff', async () => {
    const flaky = handler('t', vi.fn().mockRejectedValueOnce(new Error('ledger down')).mockRejectedValueOnce(new Error('still down')).mockResolvedValue(undefined));
    registry.register(flaky);
    store.add('t', {});

    await relay.runOnce();
    expect(store.rows[0]).toMatchObject({ publishedAt: null, lastError: 'ledger down', availableAt: new Date(NOW.getTime() + 1000) });

    // Not due yet: nothing is claimed.
    expect(await relay.runOnce()).toBe(0);

    now = new Date(NOW.getTime() + 1000);
    await relay.runOnce();
    expect(store.rows[0]).toMatchObject({ attempts: 2, lastError: 'still down', availableAt: new Date(now.getTime() + 2000) });

    now = new Date(now.getTime() + 2000);
    await relay.runOnce();
    expect(store.rows[0]).toMatchObject({ attempts: 3, publishedAt: now, lastError: null });
    expect(flaky.handle).toHaveBeenCalledTimes(3);
  });

  it('a failing event does not block the others in the batch', async () => {
    const ok = handler('ok');
    registry.register(handler('bad', async () => Promise.reject(new Error('boom'))));
    registry.register(ok);
    store.add('bad', {});
    store.add('ok', {});

    await relay.runOnce();

    expect(ok.handle).toHaveBeenCalledOnce();
    expect(store.rows.map((r) => r.publishedAt)).toEqual([null, NOW]);
  });

  it('runs every handler of the type; if one fails the event is retried for all (handlers are idempotent)', async () => {
    const first = handler('t');
    const second = handler('t', vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(undefined));
    registry.register(first);
    registry.register(second);
    store.add('t', {});

    await relay.runOnce();
    now = new Date(NOW.getTime() + 1000);
    await relay.runOnce();

    expect(first.handle).toHaveBeenCalledTimes(2);
    expect(second.handle).toHaveBeenCalledTimes(2);
    expect(store.rows[0]?.publishedAt).toEqual(now);
  });

  it('polls on its own after bootstrap and stops on shutdown', async () => {
    vi.useFakeTimers();
    try {
      const onEvent = handler('t');
      registry.register(onEvent);
      relay.onApplicationBootstrap();

      store.add('t', {});
      await vi.advanceTimersByTimeAsync(0);
      expect(onEvent.handle).toHaveBeenCalledOnce();

      store.add('t', {});
      await vi.advanceTimersByTimeAsync(1000);
      expect(onEvent.handle).toHaveBeenCalledTimes(2);

      await relay.beforeApplicationShutdown();
      store.add('t', {});
      await vi.advanceTimersByTimeAsync(5000);
      expect(onEvent.handle).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('backoffMs', () => {
  it('doubles from 1s and caps at 5 minutes', () => {
    expect([1, 2, 3, 4].map(backoffMs)).toEqual([1000, 2000, 4000, 8000]);
    expect(backoffMs(20)).toBe(300_000);
  });
});

describe('EventHandlerRegistry', () => {
  it('refuses the same handler twice', () => {
    const registry = new EventHandlerRegistry();
    const h = handler('t');
    registry.register(h);
    expect(() => registry.register(h)).toThrow(/already registered/);
    expect(registry.handlersFor('t')).toEqual([h]);
    expect(registry.handlersFor('other')).toEqual([]);
  });
});

describe('OutboxRelay tracing', () => {
  const spans = installTestTracing();

  function setup() {
    const store = new FakeStore();
    const registry = new EventHandlerRegistry();
    const metrics = new Metrics();
    const relay = new OutboxRelay(store, new InProcessEventPublisher(registry), { now: () => NOW }, { pollIntervalMs: 1000, batchSize: 10, leaseMs: 60_000 }, metrics);
    return { store, registry, metrics, relay };
  }

  it('delivers inside the trace that recorded the event, with the handler work under it', async () => {
    spans.reset();
    const { store, registry, relay } = setup();
    let traceIdInHandler: string | undefined;
    registry.register(
      handler('identity.user_registered', async () => {
        traceIdInHandler = requestContext.get()?.traceId;
        trace.getTracer('test').startSpan('provision wallet').end();
      }),
    );

    // The request that recorded the event: its context is what OutboxRepository.append stores.
    const origin = trace.getTracer('test').startSpan('POST /auth/signup');
    const carrier: Record<string, string> = { trace_id: origin.spanContext().traceId };
    propagation.inject(trace.setSpan(context.active(), origin), carrier);
    origin.end();
    store.add('identity.user_registered', { userId: 'u1' });
    store.rows[0]!.traceContext = carrier;

    await relay.runOnce();

    const delivery = spans.getFinishedSpans().find((s) => s.name === 'outbox deliver identity.user_registered')!;
    expect(delivery.spanContext().traceId).toBe(origin.spanContext().traceId);
    expect(delivery.parentSpanContext?.spanId).toBe(origin.spanContext().spanId);
    expect(delivery.attributes).toMatchObject({ 'messaging.message.id': 'e1', 'outbox.attempt': 1 });
    const work = spans.getFinishedSpans().find((s) => s.name === 'provision wallet')!;
    expect(work.parentSpanContext?.spanId).toBe(delivery.spanContext().spanId);
    expect(traceIdInHandler).toBe(origin.spanContext().traceId);
  });

  it('counts deliveries and marks a failed one on its span', async () => {
    spans.reset();
    const { store, registry, metrics, relay } = setup();
    registry.register(handler('a.ok'));
    registry.register(
      handler('a.broken', async () => {
        throw new Error('ledger down');
      }),
    );
    store.add('a.ok', {});
    store.add('a.broken', {});

    await relay.runOnce();

    const text = await metrics.render();
    expect(text).toContain('outbox_deliveries_total{type="a.ok",result="published"} 1');
    expect(text).toContain('outbox_deliveries_total{type="a.broken",result="retry"} 1');
    const failed = spans.getFinishedSpans().find((s) => s.name === 'outbox deliver a.broken')!;
    expect(failed.status).toEqual({ code: SpanStatusCode.ERROR, message: 'ledger down' });
  });

  it('starts a trace of its own for events recorded without one', async () => {
    spans.reset();
    const { store, registry, relay } = setup();
    let traceIdInHandler: string | undefined;
    registry.register(
      handler('a.old', async () => {
        traceIdInHandler = requestContext.get()?.traceId;
      }),
    );
    store.add('a.old', {});

    await relay.runOnce();

    expect(spans.getFinishedSpans().find((s) => s.name === 'outbox deliver a.old')!.parentSpanContext).toBeUndefined();
    expect(traceIdInHandler).toBe('e1');
  });
});
