import { randomUUID } from 'node:crypto';
import { fakerPT_BR } from '@faker-js/faker';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Plan, type SeedClient, type SeededPerson, buildPlan, projectBalances, seed } from '../../scripts/seed.js';
import { KeycloakCleaner, type TestApp, startApp } from './support.js';

describe('seed (e2e)', () => {
  let t: TestApp;
  const keycloak = new KeycloakCleaner();
  // Own domain, so the checks below only meet the people of this run.
  const domain = `seed${randomUUID().replace(/-/g, '').slice(0, 10)}.gac.dev`;
  const client: SeedClient = ({ method, path, body, token, headers, ip }) => t.request({ method, url: path, body, token, headers, ip });

  beforeAll(async () => {
    t = await startApp();
  });

  afterAll(async () => {
    await keycloak.cleanup();
    await t?.close();
  });

  async function run(people: number): Promise<{ plan: Plan; seeded: SeededPerson[] }> {
    const plan = buildPlan(fakerPT_BR, { people, domain });
    for (const person of plan.people) keycloak.track(person.email);
    return { plan, seeded: await seed(client, plan) };
  }

  async function operationCount(people: SeededPerson[]): Promise<number> {
    const row = await t.db
      .selectFrom('operations')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where(
        'initiated_by',
        'in',
        people.map((p) => p.userId),
      )
      .executeTakeFirstOrThrow();
    return Number(row.n);
  }

  it('creates the people, their wallets and the operations, and the ledger ends with the planned balances', async () => {
    const { plan, seeded } = await run(5);

    expect(seeded.map((p) => BigInt(p.balanceCents))).toEqual(projectBalances(plan));
    expect(await operationCount(seeded)).toBe(plan.steps.length);

    const [first, second] = seeded;
    const search = await t.request({ method: 'GET', url: `/users/search?q=${encodeURIComponent(first!.email)}`, token: second!.token });
    expect(search.body.items.map((i: any) => i.name)).toEqual([`${first!.firstName} ${first!.lastName}`]);

    const activity = await t.request({ method: 'GET', url: '/wallet/activity', token: first!.token });
    expect(activity.body.items.length).toBeGreaterThan(0);
  });

  it('creates other people when run again', async () => {
    const { plan, seeded } = await run(4);

    expect(seeded.map((p) => BigInt(p.balanceCents))).toEqual(projectBalances(plan));
    const users = await t.db.selectFrom('users').select('email').where('email', 'like', `%@${domain}`).execute();
    expect(users).toHaveLength(9);
  });
});
