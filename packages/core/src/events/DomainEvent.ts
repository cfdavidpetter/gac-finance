import { randomUUID } from 'node:crypto';

/** Fact that already happened. Persisted in the outbox in the same transaction as the aggregate. */
export abstract class DomainEvent<P> {
  readonly id = randomUUID();

  protected constructor(
    readonly type: string,
    readonly payload: P,
    readonly occurredOn: Date,
  ) {}
}
