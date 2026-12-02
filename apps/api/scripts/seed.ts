// Fills the local stack with new random people, deposits and transfers on every run.
// Everything goes through the API, so Keycloak, the database and the ledger stay consistent.
import { randomInt, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { type Faker, fakerPT_BR } from '@faker-js/faker';

export type SeedRequest = {
  method: 'GET' | 'POST';
  path: string;
  body?: unknown;
  token?: string;
  headers?: Record<string, string>;
  /** Client address. Each person has their own, so the per-IP sign up limit is never reached. */
  ip: string;
};
export type SeedResponse = { status: number; body: Record<string, unknown> | undefined };
export type SeedClient = (request: SeedRequest) => Promise<SeedResponse>;

export type Person = { firstName: string; lastName: string; email: string };
/** `from` and `to` are indexes into the plan's people. */
export type Step =
  | { kind: 'deposit'; to: number; amountCents: string }
  | { kind: 'transfer'; from: number; to: number; amountCents: string; description?: string };
export type Plan = { people: Person[]; steps: Step[] };

export const SEED_PASSWORD = 'Senha123';

const MESSAGES = [
  'Almoço de sexta',
  'Pizza',
  'Uber',
  'Café',
  'Aluguel',
  'Conta de luz',
  'Ingresso do show',
  'Presente de aniversário',
  'Metade do mercado',
  'Devolvendo o empréstimo',
  'Churrasco de domingo',
  'Academia',
  'Vaquinha do escritório',
  'Valeu pela ajuda!',
];

/**
 * Random people and operations that the API will accept: deposits within the deposit limits and transfers that
 * never exceed what the sender has at that point. The last person gets nothing, to show an empty wallet.
 */
export function buildPlan(faker: Faker, { people: count = 10, domain = 'gac.dev' }: { people?: number; domain?: string } = {}): Plan {
  if (!Number.isInteger(count) || count < 3) throw new Error('the seed needs at least 3 people');

  const emails = new Set<string>();
  const people: Person[] = [];
  while (people.length < count) {
    const firstName = faker.person.firstName();
    const lastName = faker.person.lastName();
    const email = `${slug(firstName)}.${slug(lastName)}${faker.string.numeric(4)}@${domain}`;
    if (emails.has(email)) continue;
    emails.add(email);
    people.push({ firstName, lastName, email });
  }

  const active = people.slice(0, -1).map((_, i) => i);
  const balances = people.map(() => 0n);
  const steps: Step[] = [];
  const deposit = (to: number) => {
    const amount = BigInt(faker.number.int({ min: 50, max: 3_000 }) * 100);
    balances[to] = balances[to]! + amount;
    steps.push({ kind: 'deposit', to, amountCents: amount.toString() });
  };

  for (const i of active) deposit(i);
  for (let n = 0; n < count * 2; n++) {
    if (faker.datatype.boolean(0.15)) deposit(faker.helpers.arrayElement(active));

    const senders = active.filter((i) => balances[i]! >= 200n);
    if (!senders.length) break;
    const from = faker.helpers.arrayElement(senders);
    const to = faker.helpers.arrayElement(active.filter((i) => i !== from));
    const amount = BigInt(faker.number.int({ min: 100, max: Number(min(balances[from]! / 2n, 5_000_000n)) }));
    balances[from] = balances[from]! - amount;
    balances[to] = balances[to]! + amount;
    const description = faker.datatype.boolean(0.7) ? faker.helpers.arrayElement(MESSAGES) : undefined;
    steps.push({ kind: 'transfer', from, to, amountCents: amount.toString(), ...(description ? { description } : {}) });
  }
  return { people, steps };
}

/** Balance of each person once every step ran. */
export function projectBalances(plan: Plan): bigint[] {
  const balances = plan.people.map(() => 0n);
  for (const step of plan.steps) {
    if (step.kind === 'transfer') balances[step.from] = balances[step.from]! - BigInt(step.amountCents);
    balances[step.to] = balances[step.to]! + BigInt(step.amountCents);
  }
  return balances;
}

export type SeededPerson = Person & { userId: string; token: string; ip: string; balanceCents: string };

export type SeedOptions = {
  log?: (line: string) => void;
  walletTimeoutMs?: number;
  /** Waits between polls (wallet provisioning, pending operations). */
  sleep?: (ms: number) => Promise<void>;
};

export async function seed(client: SeedClient, plan: Plan, options: SeedOptions = {}): Promise<SeededPerson[]> {
  const { log = () => {}, walletTimeoutMs = 15_000, sleep = delay } = options;
  const people: SeededPerson[] = [];

  for (const person of plan.people) {
    const ip = randomPrivateIp();
    const signUp = await client({ method: 'POST', path: '/auth/signup', body: { ...person, password: SEED_PASSWORD }, ip });
    if (signUp.status !== 201) fail('sign up', person.email, signUp);

    const signIn = await client({ method: 'POST', path: '/auth/signin', body: { email: person.email, password: SEED_PASSWORD }, ip });
    if (signIn.status !== 200) fail('sign in', person.email, signIn);
    const token = String(signIn.body?.accessToken);

    await activeWallet(client, token, ip, person.email, walletTimeoutMs, sleep);
    people.push({ ...person, userId: String(signUp.body?.id), token, ip, balanceCents: '0' });
    log(`person    ${person.firstName} ${person.lastName} <${person.email}>`);
  }

  for (const step of plan.steps) {
    const actor = people[step.kind === 'deposit' ? step.to : step.from]!;
    const request: SeedRequest =
      step.kind === 'deposit'
        ? { method: 'POST', path: '/wallet/deposits', body: { amountCents: step.amountCents }, token: actor.token, ip: actor.ip }
        : {
            method: 'POST',
            path: '/wallet/transfers',
            body: {
              recipientId: people[step.to]!.userId,
              amountCents: step.amountCents,
              ...(step.description ? { description: step.description } : {}),
            },
            token: actor.token,
            ip: actor.ip,
          };
    await settle(client, { ...request, headers: { 'idempotency-key': randomUUID() } }, sleep);
    log(
      step.kind === 'deposit'
        ? `deposit   ${formatCents(step.amountCents).padStart(12)}  → ${actor.firstName} ${actor.lastName}`
        : `transfer  ${formatCents(step.amountCents).padStart(12)}  ${actor.firstName} ${actor.lastName} → ${people[step.to]!.firstName} ${people[step.to]!.lastName}`,
    );
  }

  for (const seeded of people) {
    const wallet = await client({ method: 'GET', path: '/wallet', token: seeded.token, ip: seeded.ip });
    if (wallet.status !== 200) fail('read wallet', seeded.email, wallet);
    seeded.balanceCents = String(wallet.body?.balanceCents);
  }
  return people;
}

/** The wallet is provisioned shortly after sign up. */
async function activeWallet(client: SeedClient, token: string, ip: string, email: string, timeoutMs: number, sleep: (ms: number) => Promise<void>) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await client({ method: 'GET', path: '/wallet', token, ip });
    if (res.status === 200 && res.body?.status === 'ACTIVE') return;
    if (Date.now() > deadline) fail(`wait for the wallet (${timeoutMs}ms)`, email, res);
    await sleep(200);
  }
}

/** 202 means the ledger has not confirmed yet: the same key is sent again until it settles. */
async function settle(client: SeedClient, request: SeedRequest, sleep: (ms: number) => Promise<void>) {
  for (let attempt = 1; ; attempt++) {
    const res = await client(request);
    if (res.status === 201) return;
    if (res.status !== 202 || attempt === 10) fail(request.path, '', res);
    await sleep(500);
  }
}

function fail(what: string, who: string, res: SeedResponse): never {
  throw new Error(`seed: ${what}${who ? ` for ${who}` : ''} failed with ${res.status}: ${JSON.stringify(res.body)}`);
}

function slug(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z]/g, '');
}

function min(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

function randomPrivateIp(): string {
  return `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatCents(cents: string): string {
  return (Number(cents) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** HTTP client for a running API. X-Forwarded-For is honored because the API trusts local proxies (TRUST_PROXY). */
export function httpClient(baseUrl: string): SeedClient {
  return async ({ method, path, body, token, headers, ip }) => {
    const res = await fetch(new URL(path, baseUrl), {
      method,
      headers: {
        'x-forwarded-for': ip,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : undefined };
  };
}

async function main() {
  const count = Number(process.argv[2] ?? 10);
  if (!Number.isInteger(count) || count < 3 || count > 200) {
    console.error('usage: seed [people], between 3 and 200 (default 10)');
    process.exit(1);
  }
  const baseUrl = process.env.API_URL ?? `http://localhost:${process.env.API_PORT ?? 3333}`;
  const live = await fetch(new URL('/health/live', baseUrl)).catch(() => null);
  if (!live?.ok) {
    console.error(`API is not reachable at ${baseUrl}. Start the stack with make up.`);
    process.exit(1);
  }

  const people = await seed(httpClient(baseUrl), buildPlan(fakerPT_BR, { people: count }), { log: (line) => console.log(`  ${line}`) });

  console.log(`\nPassword for everyone: ${SEED_PASSWORD}\n`);
  console.table(people.map((p) => ({ name: `${p.firstName} ${p.lastName}`, email: p.email, balance: formatCents(p.balanceCents) })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
