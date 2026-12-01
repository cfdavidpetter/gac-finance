import { Injectable } from '@nestjs/common';
import type { PublishedEvent } from '@gac/core';
import { EventHandlerRegistry } from './EventHandlerRegistry.js';

/**
 * Where the outbox relay delivers events. Today the handlers run in this process; a message broker
 * would be another implementation, with the handlers moving to its consumers.
 */
export abstract class EventPublisher {
  /** Resolves once the event is delivered. Throwing makes the relay retry it later. */
  abstract publish(event: PublishedEvent): Promise<void>;
}

/**
 * Runs every handler of the event type, in registration order. If one fails, the event is retried and the
 * handlers that already succeeded run again: that is why handlers must be idempotent.
 */
@Injectable()
export class InProcessEventPublisher extends EventPublisher {
  constructor(private readonly registry: EventHandlerRegistry) {
    super();
  }

  async publish(event: PublishedEvent): Promise<void> {
    for (const handler of this.registry.handlersFor(event.type)) {
      await handler.handle(event);
    }
  }
}
