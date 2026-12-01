import { Injectable } from '@nestjs/common';
import type { EventHandler } from '@gac/core';

/** Event type -> handlers. Each module registers its handlers on init. */
@Injectable()
export class EventHandlerRegistry {
  private readonly handlers = new Map<string, EventHandler[]>();

  register(handler: EventHandler): void {
    const list = this.handlers.get(handler.eventType) ?? [];
    if (list.includes(handler)) throw new Error(`handler already registered for ${handler.eventType}`);
    this.handlers.set(handler.eventType, [...list, handler]);
  }

  handlersFor(eventType: string): readonly EventHandler[] {
    return this.handlers.get(eventType) ?? [];
  }
}
