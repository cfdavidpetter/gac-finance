/** An event as read back from the outbox: plain data, with the payload still untyped. */
export type PublishedEvent = {
  id: string;
  type: string;
  payload: unknown;
  occurredOn: Date;
};

/**
 * Reacts to one event type. Delivery is at least once: the same event can arrive again after a failure,
 * so handlers must be idempotent. Throwing makes the event be retried later.
 */
export interface EventHandler {
  readonly eventType: string;
  handle(event: PublishedEvent): Promise<void>;
}
