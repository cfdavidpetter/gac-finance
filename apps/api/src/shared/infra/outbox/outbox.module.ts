import { Global, Module } from '@nestjs/common';
import { AppConfig } from '../config/AppConfig.js';
import { OutboxRepository } from '../database/OutboxRepository.js';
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
export class OutboxModule {}
