import { type BeforeApplicationShutdown, Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { CLOCK, type Clock, type PublishedEvent } from '@gac/core';
import { context, propagation, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import { suppressTracing } from '@opentelemetry/core';
import { Metrics } from '../observability/Metrics.js';
import { requestContext } from '../observability/RequestContext.js';
import { EventPublisher } from './EventPublisher.js';

/** `traceContext` is the trace of the flow that recorded the event (see OutboxRepository.append). */
export type ClaimedEvent = PublishedEvent & { attempts: number; traceContext?: Record<string, string> };

/** Outbox table operations the relay needs. */
export interface OutboxStore {
  /**
   * Locks up to `limit` events that are due, so no other relay takes them until `leaseUntil`, and counts the
   * attempt. If this process dies mid-delivery, the lease expires and another relay picks the event up.
   */
  claim(limit: number, now: Date, leaseUntil: Date): Promise<ClaimedEvent[]>;
  markPublished(id: string, now: Date): Promise<void>;
  markFailed(id: string, error: string, retryAt: Date): Promise<void>;
}

export const OUTBOX_STORE = Symbol('OUTBOX_STORE');

export type OutboxRelayOptions = {
  pollIntervalMs: number;
  batchSize: number;
  /** How long a claimed event stays invisible to other relays. Must exceed the slowest delivery. */
  leaseMs: number;
};

export const OUTBOX_RELAY_OPTIONS = Symbol('OUTBOX_RELAY_OPTIONS');

const MAX_BACKOFF_MS = 5 * 60_000;

const tracer = trace.getTracer('gac-finance-api/outbox');

/** 1s, 2s, 4s... capped at 5 minutes. `attempts` already counts the failed one. */
export function backoffMs(attempts: number): number {
  return Math.min(1000 * 2 ** Math.max(attempts - 1, 0), MAX_BACKOFF_MS);
}

/** Reads due events from the outbox and hands them to the publisher, after the transaction that wrote them committed. */
@Injectable()
export class OutboxRelay implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(OutboxRelay.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private stopped = true;

  constructor(
    @Inject(OUTBOX_STORE) private readonly store: OutboxStore,
    private readonly publisher: EventPublisher,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(OUTBOX_RELAY_OPTIONS) private readonly options: OutboxRelayOptions,
    private readonly metrics: Metrics,
  ) {}

  onApplicationBootstrap(): void {
    this.stopped = false;
    this.schedule(0);
  }

  /** Lets the batch in progress finish before the database pool closes. */
  async beforeApplicationShutdown(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  /** Delivers one batch. Returns how many events were claimed. */
  async runOnce(): Promise<number> {
    const now = this.clock.now();
    // Polling runs every second: tracing it would bury the traces that matter.
    const events = await context.with(suppressTracing(context.active()), () =>
      this.store.claim(this.options.batchSize, now, new Date(now.getTime() + this.options.leaseMs)),
    );
    for (const event of events) await this.deliver(event);
    return events.length;
  }

  /** Runs inside the trace that recorded the event, so the delivery shows up right after its cause. */
  private deliver(event: ClaimedEvent): Promise<void> {
    const carrier = event.traceContext ?? {};
    const parent = propagation.extract(ROOT_CONTEXT, carrier);
    const store = { traceId: carrier.trace_id ?? event.id };
    const attributes = { 'messaging.system': 'outbox', 'messaging.message.id': event.id, 'messaging.destination.name': event.type, 'outbox.attempt': event.attempts };

    return requestContext.run(store, () =>
      tracer.startActiveSpan(`outbox deliver ${event.type}`, { kind: SpanKind.CONSUMER, attributes }, parent, async (span) => {
        try {
          await this.publisher.publish(event);
          await this.store.markPublished(event.id, this.clock.now());
          this.metrics.outboxDeliveries.inc({ type: event.type, result: 'published' });
        } catch (error) {
          const retryAt = new Date(this.clock.now().getTime() + backoffMs(event.attempts));
          const message = error instanceof Error ? error.message : String(error);
          span.recordException(error instanceof Error ? error : message);
          span.setStatus({ code: SpanStatusCode.ERROR, message });
          this.metrics.outboxDeliveries.inc({ type: event.type, result: 'retry' });
          this.logger.warn({ msg: 'event delivery failed, will retry', eventId: event.id, type: event.type, attempts: event.attempts, retryAt, error: message });
          await this.store.markFailed(event.id, message, retryAt);
        } finally {
          span.end();
        }
      }),
    );
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.running = this.tick().finally(() => (this.running = undefined));
    }, delayMs);
  }

  /** A full batch means there may be more: go again right away. Otherwise wait for the next poll. */
  private async tick(): Promise<void> {
    let claimed = 0;
    try {
      claimed = await this.runOnce();
    } catch (error) {
      this.logger.error({ msg: 'outbox relay failed', error: error instanceof Error ? error.message : String(error) });
    }
    this.schedule(claimed === this.options.batchSize ? 0 : this.options.pollIntervalMs);
  }
}
