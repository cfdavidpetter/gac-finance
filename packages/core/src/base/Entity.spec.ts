import { describe, expect, it } from 'vitest';
import { DomainEvent } from '../events/DomainEvent.js';
import { EntityIdVO } from '../vo/EntityIdVO.js';
import { AggregateRoot } from './Entity.js';

class Happened extends DomainEvent<{ n: number }> {
  constructor(n: number) {
    super('test.happened', { n }, new Date('2026-01-01T00:00:00Z'));
  }
}

class Sample extends AggregateRoot<{ n: number }> {
  static create(n: number) {
    const s = new Sample({ n });
    s.raiseEvent(new Happened(n));
    return s;
  }

  static restore(id: string, version: number) {
    return new Sample({ n: 0 }, new EntityIdVO(id), version);
  }
}

describe('Entity', () => {
  it('generates an id when none is given', () => {
    expect(Sample.create(1).id.value).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('pullEvents returns the raised events once', () => {
    const s = Sample.create(7);
    const events = s.pullEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'test.happened', payload: { n: 7 } });
    expect(s.pullEvents()).toEqual([]);
  });

  it('keeps the restored version and bumps it', () => {
    const s = Sample.restore('8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f', 3);
    s.bumpVersion();
    expect(s.version).toBe(4);
  });
});
