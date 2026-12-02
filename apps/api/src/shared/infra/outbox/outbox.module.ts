import { Global, Inject, Module, type OnModuleInit } from '@nestjs/common';
import { CLOCK, type Clock } from '@gac/core';
import { AppConfig } from '../config/AppConfig.js';
import { OutboxRepository } from '../database/OutboxRepository.js';
import { Metrics } from '../observability/Metrics.js';
import { EventHandlerRegistry } from './EventHandlerRegistry.js';
import { EventPublisher, InProcessEventPublisher } from './EventPublisher.js';
import { OUTBOX_RELAY_OPTIONS, OUTBOX_STORE, OutboxRelay, type OutboxRelayOptions } from './OutboxRelay.js';

@Global()
@Module({
  providers: [
    EventHandlerRegistry,
    { provide: EventPublisher, useClass: InProcessEventPublisher },
    { provide: OUTBOX_STORE, useExisting: OutboxRepository },
    {
      provide: OUTBOX_RELAY_OPTIONS,
      useFactory: (config: AppConfig): OutboxRelayOptions => ({ pollIntervalMs: config.outboxPollIntervalMs, batchSize: 20, leaseMs: 60_000 }),
      inject: [AppConfig],
    },
    OutboxRelay,
  ],
  exports: [EventHandlerRegistry, OutboxRelay],
})
export class OutboxModule implements OnModuleInit {
  constructor(
    private readonly metrics: Metrics,
    private readonly outbox: OutboxRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    const backlog = () => this.outbox.backlog(this.clock.now());
    this.metrics.gauge('outbox_pending_events', 'Events waiting to be delivered', [], async (set) => set({}, (await backlog()).pending));
    this.metrics.gauge('outbox_oldest_pending_age_seconds', 'How long the oldest undelivered event has waited', [], async (set) =>
      set({}, (await backlog()).oldestAgeSeconds),
    );
  }
}
