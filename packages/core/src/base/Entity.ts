import type { DomainEvent } from '../events/DomainEvent.js';
import { EntityIdVO } from '../vo/EntityIdVO.js';

export abstract class Entity<P> {
  private readonly _id: EntityIdVO;
  private _version: number;
  private _events: DomainEvent<unknown>[] = [];

  protected constructor(
    protected props: P,
    id?: EntityIdVO,
    version = 0,
  ) {
    this._id = id ?? new EntityIdVO();
    this._version = version;
  }

  get id(): EntityIdVO {
    return this._id;
  }

  get version(): number {
    return this._version;
  }

  protected raiseEvent(event: DomainEvent<unknown>): void {
    this._events.push(event);
  }

  /** Returns the pending events and clears the list. */
  pullEvents(): DomainEvent<unknown>[] {
    const events = this._events;
    this._events = [];
    return events;
  }

  /** Called by the repository after a successful versioned UPDATE. */
  bumpVersion(): void {
    this._version += 1;
  }
}

export abstract class AggregateRoot<P> extends Entity<P> {}
