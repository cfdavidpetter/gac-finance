import type { EventHandler, PublishedEvent } from '@gac/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventHandlerRegistry } from './EventHandlerRegistry.js';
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
    return due.map(({ id, type, payload, occurredOn, attempts }) => ({ id, type, payload, occurredOn, attempts }));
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
    relay = new OutboxRelay(store, new InProcessEventPublisher(registry), { now: () => now }, { pollIntervalMs: 1000, batchSize: 10, leaseMs: 60_000 });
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
