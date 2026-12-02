import { fakerPT_BR } from '@faker-js/faker';
import { describe, expect, it } from 'vitest';
import { type Plan, SEED_PASSWORD, type SeedRequest, type SeedResponse, buildPlan, projectBalances, seed } from './seed.js';

function planFor(seedValue: number, people = 10, domain?: string): Plan {
  fakerPT_BR.seed(seedValue);
  return buildPlan(fakerPT_BR, { people, ...(domain ? { domain } : {}) });
}

/** Just enough of the API: accounts, provisioning delay, idempotent operations and the balance check. */
class FakeApi {
  readonly users = new Map<string, { id: string; password: string; polls: number }>();
  readonly balances = new Map<string, bigint>();
  readonly operations = new Map<string, string>();
  readonly requests: SeedRequest[] = [];
  /** How many operations are answered with 202 the first time they are seen. */
  slow = 0;
  /** Polls of GET /wallet before the wallet is active. */
  provisioningPolls = 2;

  readonly client = async (request: SeedRequest): Promise<SeedResponse> => {
    this.requests.push(request);
    const body = (request.body ?? {}) as Record<string, string>;
    const user = request.token ? this.users.get(request.token) : undefined;
    const key = request.headers?.['idempotency-key'] ?? '';

    switch (`${request.method} ${request.path}`) {
      case 'POST /auth/signup':
        if (this.users.has(body.email!)) return { status: 409, body: { errors: [{ code: 'EMAIL_ALREADY_REGISTERED' }] } };
        this.users.set(body.email!, { id: `id-${body.email}`, password: body.password!, polls: 0 });
        this.balances.set(`id-${body.email}`, 0n);
        return { status: 201, body: { id: `id-${body.email}` } };
      case 'POST /auth/signin': {
        const found = this.users.get(body.email!);
        if (found?.password !== body.password) return { status: 401, body: { errors: [{ code: 'INVALID_CREDENTIALS' }] } };
        return { status: 200, body: { accessToken: body.email } };
      }
      case 'GET /wallet': {
        const active = user!.polls++ >= this.provisioningPolls;
        return { status: 200, body: { status: active ? 'ACTIVE' : 'PROVISIONING', balanceCents: String(this.balances.get(user!.id)) } };
      }
      case 'POST /wallet/deposits':
      case 'POST /wallet/transfers': {
        if (!this.operations.has(key) && this.slow > 0) {
          this.slow--;
          this.operations.set(key, 'pending');
          return { status: 202, body: { status: 'PENDING' } };
        }
        if (this.operations.get(key) !== 'posted') {
          const amount = BigInt(body.amountCents!);
          if (request.path === '/wallet/transfers') {
            if (this.balances.get(user!.id)! < amount) return { status: 422, body: { errors: [{ code: 'INSUFFICIENT_BALANCE' }] } };
            this.balances.set(user!.id, this.balances.get(user!.id)! - amount);
            this.balances.set(body.recipientId!, this.balances.get(body.recipientId!)! + amount);
          } else {
            this.balances.set(user!.id, this.balances.get(user!.id)! + amount);
          }
          this.operations.set(key, 'posted');
        }
        return { status: 201, body: { status: 'POSTED' } };
      }
      default:
        throw new Error(`unexpected ${request.method} ${request.path}`);
    }
  };
}

const noWait = async () => {};

describe('buildPlan', () => {
  const plans = Array.from({ length: 30 }, (_, i) => planFor(i + 1));

  it('creates the number of people asked for, with distinct emails on the given domain', () => {
    const plan = planFor(1, 25, 'example.test');

    expect(plan.people).toHaveLength(25);
    expect(new Set(plan.people.map((p) => p.email)).size).toBe(25);
    for (const p of plan.people) {
      expect(p.email).toMatch(/^[a-z]+\.[a-z]+\d{4}@example\.test$/);
      expect(p.firstName.trim()).not.toBe('');
      expect(p.lastName.trim()).not.toBe('');
    }
  });

  it('turns accents in names into plain letters in the email', () => {
    const plan = plans.flatMap((p) => p.people).find((p) => /[^a-z ]/i.test(p.firstName + p.lastName));

    expect(plan, 'no accented name in 30 plans').toBeDefined();
    expect(plan!.email).toMatch(/^[a-z]+\.[a-z]+\d{4}@gac\.dev$/);
  });

  it('never sends more than the sender has at that point, and never to themselves', () => {
    for (const plan of plans) {
      const balances = plan.people.map(() => 0n);
      for (const step of plan.steps) {
        if (step.kind === 'transfer') {
          expect(step.to).not.toBe(step.from);
          balances[step.from] = balances[step.from]! - BigInt(step.amountCents);
          expect(balances[step.from]).toBeGreaterThanOrEqual(0n);
        }
        balances[step.to] = balances[step.to]! + BigInt(step.amountCents);
      }
    }
  });

  it('keeps amounts and messages within the API limits', () => {
    for (const step of plans.flatMap((p) => p.steps)) {
      const amount = BigInt(step.amountCents);
      if (step.kind === 'deposit') {
        expect(amount).toBeGreaterThanOrEqual(100n);
        expect(amount).toBeLessThanOrEqual(5_000_000n);
      } else {
        expect(amount).toBeGreaterThanOrEqual(1n);
        expect(amount).toBeLessThanOrEqual(5_000_000n);
        expect(step.description?.length ?? 0).toBeLessThanOrEqual(140);
      }
    }
  });

  it('gives everyone but the last person money and transfers between them', () => {
    for (const plan of plans) {
      const last = plan.people.length - 1;
      expect(projectBalances(plan)[last]).toBe(0n);
      expect(plan.steps.some((s) => s.kind === 'transfer')).toBe(true);
      expect(plan.steps.every((s) => s.to !== last && (s.kind === 'deposit' || s.from !== last))).toBe(true);
    }
  });

  it('is different on every run unless the faker seed is fixed', () => {
    expect(planFor(7)).toEqual(planFor(7));
    expect(planFor(7).people).not.toEqual(planFor(8).people);
  });

  it('needs at least 3 people', () => {
    fakerPT_BR.seed(1);
    expect(() => buildPlan(fakerPT_BR, { people: 2 })).toThrow('at least 3 people');
  });
});

describe('seed', () => {
  it('creates everyone and runs every step, ending with the planned balances', async () => {
    const api = new FakeApi();
    const plan = planFor(1);

    const people = await seed(api.client, plan, { sleep: noWait });

    expect(people.map((p) => p.email)).toEqual(plan.people.map((p) => p.email));
    expect(people.map((p) => BigInt(p.balanceCents))).toEqual(projectBalances(plan));
    expect(api.operations.size).toBe(plan.steps.length);
    expect([...api.users.values()].every((u) => u.password === SEED_PASSWORD)).toBe(true);
  });

  it('adds new people on every run', async () => {
    const api = new FakeApi();

    await seed(api.client, planFor(1), { sleep: noWait });
    await seed(api.client, planFor(2), { sleep: noWait });

    expect(api.users.size).toBe(20);
  });

  it('sends a new idempotency key per step', async () => {
    const api = new FakeApi();
    const plan = planFor(1);

    await seed(api.client, plan, { sleep: noWait });

    const keys = api.requests.filter((r) => r.path.startsWith('/wallet/') && r.method === 'POST').map((r) => r.headers?.['idempotency-key']);
    expect(new Set(keys).size).toBe(plan.steps.length);
  });

  it('gives each person their own address, so the sign up limit per address is never reached', async () => {
    const api = new FakeApi();

    await seed(api.client, planFor(1), { sleep: noWait });

    const ips = api.requests.filter((r) => r.path === '/auth/signup').map((r) => r.ip);
    expect(new Set(ips).size).toBe(10);
    for (const ip of ips) expect(ip).toMatch(/^10\.\d+\.\d+\.\d+$/);
  });

  it('waits for each wallet to be provisioned before using it', async () => {
    const api = new FakeApi();
    api.provisioningPolls = 5;
    const plan = planFor(1);

    await seed(api.client, plan, { sleep: noWait });

    const polls = api.requests.filter((r) => r.path === '/wallet' && r.token === plan.people[0]!.email);
    expect(polls.length).toBeGreaterThanOrEqual(6);
  });

  it('gives up when a wallet never becomes active', async () => {
    const api = new FakeApi();
    api.provisioningPolls = Number.POSITIVE_INFINITY;

    await expect(seed(api.client, planFor(1), { sleep: noWait, walletTimeoutMs: 0 })).rejects.toThrow('wait for the wallet');
  });

  it('sends a pending operation again with the same key until it settles', async () => {
    const api = new FakeApi();
    api.slow = 3;
    const plan = planFor(1);

    const people = await seed(api.client, plan, { sleep: noWait });

    const posts = api.requests.filter((r) => r.path.startsWith('/wallet/') && r.method === 'POST');
    expect(posts).toHaveLength(plan.steps.length + 3);
    expect(posts[1]!.headers).toEqual(posts[0]!.headers);
    expect(people.map((p) => BigInt(p.balanceCents))).toEqual(projectBalances(plan));
  });

  it('stops with the status and body when the API refuses something', async () => {
    const api = new FakeApi();
    const plan = planFor(1);
    await seed(api.client, plan, { sleep: noWait });

    await expect(seed(api.client, plan, { sleep: noWait })).rejects.toThrow(
      new RegExp(`sign up for ${plan.people[0]!.email.replace('.', '\\.')} failed with 409: .*EMAIL_ALREADY_REGISTERED`),
    );
  });
});
