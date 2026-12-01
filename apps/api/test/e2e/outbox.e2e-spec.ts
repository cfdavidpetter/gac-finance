import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OutboxRepository } from '../../src/shared/infra/database/OutboxRepository.js';
import { startApp, type TestApp } from './support.js';

let t: TestApp;
let outbox: OutboxRepository;

// Rows are due far in the future, so the relay running inside the app never touches them.
const FUTURE = new Date('2100-01-01T00:00:00Z');
const AFTER = new Date('2100-01-01T00:00:01Z');
const LEASE = new Date('2100-01-01T00:01:00Z');
const ALL = 10_000;

beforeAll(async () => {
  t = await startApp();
  outbox = t.app.get(OutboxRepository);
  // Lease whatever earlier test files left pending, so only this file's rows are due below.
  await outbox.claim(ALL, AFTER, new Date('2200-01-01T00:00:00Z'));
});

afterAll(async () => {
  await t?.close();
});

async function insertDueEvents(type: string, count: number): Promise<string[]> {
  const ids = Array.from({ length: count }, () => randomUUID());
  await t.db
    .insertInto('outbox_events')
    .values(ids.map((id, i) => ({ id, type, payload: '{}', occurred_on: new Date(FUTURE.getTime() + i), available_at: FUTURE, published_at: null, last_error: null })))
    .execute();
  return ids;
}

describe('OutboxRepository.claim', () => {
  it('concurrent claims never take the same event (FOR UPDATE SKIP LOCKED)', async () => {
    const type = `test.${randomUUID()}`;
    const ids = await insertDueEvents(type, 30);

    const batches = await Promise.all(Array.from({ length: 6 }, () => outbox.claim(10, AFTER, LEASE)));
    const claimed = batches.flat().filter((e) => e.type === type).map((e) => e.id);

    expect(claimed).toHaveLength(30);
    expect(new Set(claimed).size).toBe(30);
    expect(new Set(claimed)).toEqual(new Set(ids));
  });

  it('a claimed event is leased: not claimed again until the lease expires', async () => {
    const type = `test.${randomUUID()}`;
    const [id] = await insertDueEvents(type, 1);

    const first = await outbox.claim(ALL, AFTER, LEASE);
    expect(first.find((e) => e.id === id)).toMatchObject({ attempts: 1 });
    expect((await outbox.claim(ALL, AFTER, LEASE)).find((e) => e.id === id)).toBeUndefined();

    const afterLease = await outbox.claim(ALL, new Date(LEASE.getTime() + 1), new Date(LEASE.getTime() + 60_000));
    expect(afterLease.find((e) => e.id === id)).toMatchObject({ attempts: 2 });
  });

  it('published events are never claimed; failed ones come back at retryAt with the error kept', async () => {
    const type = `test.${randomUUID()}`;
    const [published, failed] = await insertDueEvents(type, 2);
    await outbox.claim(ALL, AFTER, LEASE);
    await outbox.markPublished(published!, AFTER);
    const retryAt = new Date(AFTER.getTime() + 5000);
    await outbox.markFailed(failed!, 'x'.repeat(5000), retryAt);

    const row = await t.db.selectFrom('outbox_events').selectAll().where('id', '=', failed!).executeTakeFirstOrThrow();
    expect(row.last_error).toHaveLength(1000);
    expect(row.available_at).toEqual(retryAt);

    const again = (await outbox.claim(ALL, retryAt, LEASE)).filter((e) => e.type === type).map((e) => e.id);
    expect(again).toEqual([failed]);
  });
});
