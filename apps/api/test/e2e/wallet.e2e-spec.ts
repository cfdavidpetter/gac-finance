import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { KeycloakCleaner, startApp, type TestApp, uniqueEmail } from './support.js';

const PASSWORD = 'Secret123';

let t: TestApp;
const keycloak = new KeycloakCleaner();

beforeAll(async () => {
  t = await startApp();
});

afterAll(async () => {
  await keycloak.cleanup();
  await t?.close();
});

/** Signs up and in. Returns the user id and an access token. */
async function newUser(): Promise<{ userId: string; token: string }> {
  const email = keycloak.track(uniqueEmail());
  const signUp = await t.request({ method: 'POST', url: '/auth/signup', body: { email, password: PASSWORD, firstName: 'Ana', lastName: 'Souza' } });
  expect(signUp.status).toBe(201);
  const signIn = await t.request({ method: 'POST', url: '/auth/signin', body: { email, password: PASSWORD } });
  expect(signIn.status).toBe(200);
  return { userId: signUp.body.id, token: signIn.body.accessToken };
}

/** The wallet is provisioned by the outbox relay, shortly after sign up. */
async function activeWallet(token: string, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await t.request({ method: 'GET', url: '/wallet', token });
    if (res.status === 200 && res.body.status === 'ACTIVE') return res.body;
    if (Date.now() > deadline) throw new Error(`wallet not active after ${timeoutMs}ms: ${res.status} ${JSON.stringify(res.body)}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** `null` sends no Idempotency-Key. */
function deposit(token: string, amountCents: unknown, idempotencyKey: string | null = randomUUID()) {
  return t.request({
    method: 'POST',
    url: '/wallet/deposits',
    token,
    body: { amountCents },
    headers: idempotencyKey ? { 'idempotency-key': idempotencyKey } : {},
  });
}

async function balanceOf(token: string): Promise<string> {
  const res = await t.request({ method: 'GET', url: '/wallet', token });
  expect(res.status).toBe(200);
  return res.body.balanceCents;
}

function expectError(res: { status: number; body: any }, status: number, code: string) {
  expect(res.status).toBe(status);
  expect(res.body).toMatchObject({ statusCode: status, errors: expect.arrayContaining([expect.objectContaining({ code })]) });
}

describe('wallet provisioning', () => {
  it('sign up gives the user an ACTIVE wallet with zero balance, through the outbox', async () => {
    const { userId, token } = await newUser();

    const wallet = await activeWallet(token);
    expect(wallet).toEqual({ id: expect.any(String), status: 'ACTIVE', currency: 'BRL', balanceCents: '0' });

    const row = await t.db.selectFrom('wallets').selectAll().where('user_id', '=', userId).executeTakeFirstOrThrow();
    expect(row).toMatchObject({ id: wallet.id, status: 'ACTIVE', currency: 'BRL', version: 1 });

    const events = await t.db.selectFrom('outbox_events').selectAll().where('type', '=', 'identity.user_registered').execute();
    const event = events.find((e) => (e.payload as { userId: string }).userId === userId);
    expect(event?.published_at).not.toBeNull();
    expect(event?.last_error).toBeNull();

    const account = await fetch(`${process.env.LEDGER_URL}/v2/${process.env.LEDGER_NAME}/accounts/users:${wallet.id}:wallet`);
    const { data } = (await account.json()) as { data: { metadata: Record<string, string> } };
    expect(data.metadata).toEqual({ walletId: wallet.id, userId });
  });

  it('requires authentication', async () => {
    expectError(await t.request({ method: 'GET', url: '/wallet' }), 401, 'MISSING_TOKEN');
  });
});

describe('POST /wallet/deposits', () => {
  let token: string;

  beforeAll(async () => {
    ({ token } = await newUser());
    await activeWallet(token);
  });

  it('credits the wallet: 201 POSTED and the balance comes from the ledger', async () => {
    const before = BigInt(await balanceOf(token));

    const res = await deposit(token, '10050');

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      type: 'DEPOSIT',
      status: 'POSTED',
      amountCents: '10050',
      currency: 'BRL',
      createdAt: expect.any(String),
    });
    expect(BigInt(await balanceOf(token)) - before).toBe(10_050n);

    const row = await t.db.selectFrom('operations').selectAll().where('id', '=', res.body.id).executeTakeFirstOrThrow();
    expect(row).toMatchObject({ status: 'POSTED', amount_cents: '10050', failure_code: null });
    expect(row.ledger_transaction_id).toMatch(/^\d+$/);
  });

  it('the same Idempotency-Key returns the same operation and never credits twice', async () => {
    const key = randomUUID();
    const before = BigInt(await balanceOf(token));

    const first = await deposit(token, '500', key);
    const retry = await deposit(token, '500', key);

    expect(first.status).toBe(201);
    expect(retry.status).toBe(201);
    expect(retry.body).toEqual(first.body);
    expect(BigInt(await balanceOf(token)) - before).toBe(500n);
  });

  it('concurrent requests with the same key create one operation and credit once', async () => {
    const key = randomUUID();
    const before = BigInt(await balanceOf(token));

    const results = await Promise.all(Array.from({ length: 5 }, () => deposit(token, '700', key)));

    expect(results.map((r) => r.status).every((s) => s === 201 || s === 202)).toBe(true);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    const rows = await t.db.selectFrom('operations').select('id').where('idempotency_key', '=', key).execute();
    expect(rows).toHaveLength(1);
    expect(BigInt(await balanceOf(token)) - before).toBe(700n);
  });

  it('refuses the same key with another amount: 422 IDEMPOTENCY_KEY_REUSED', async () => {
    const key = randomUUID();
    await deposit(token, '100', key);
    expectError(await deposit(token, '200', key), 422, 'IDEMPOTENCY_KEY_REUSED');
  });

  it.each([
    ['below R$ 1,00', '99'],
    ['above R$ 50.000,00', '5000001'],
    ['zero', '0'],
  ])('refuses an amount %s: 400 INVALID_AMOUNT', async (_, amount) => {
    expectError(await deposit(token, amount), 400, 'INVALID_AMOUNT');
  });

  it.each([
    ['a decimal string', '100.50'],
    ['a JSON number', 10000],
    ['a negative amount', '-100'],
    ['no amount', undefined],
  ])('refuses %s: 400 VALIDATION_ERROR', async (_, amount) => {
    expectError(await deposit(token, amount), 400, 'VALIDATION_ERROR');
  });

  it('requires an Idempotency-Key', async () => {
    const res = await deposit(token, '100', null);
    expectError(res, 400, 'VALIDATION_ERROR');
    expect(res.body.errors[0].message).toMatch(/idempotencyKey/);
  });

  it('requires authentication', async () => {
    const res = await t.request({ method: 'POST', url: '/wallet/deposits', body: { amountCents: '100' }, headers: { 'idempotency-key': randomUUID() } });
    expectError(res, 401, 'MISSING_TOKEN');
  });

  it('each user deposits into their own wallet only', async () => {
    const other = await newUser();
    await activeWallet(other.token);
    const mine = BigInt(await balanceOf(token));

    await deposit(other.token, '300');

    expect(await balanceOf(other.token)).toBe('300');
    expect(BigInt(await balanceOf(token))).toBe(mine);
  });

  it('the same key used by two users are two different operations', async () => {
    const other = await newUser();
    await activeWallet(other.token);
    const key = randomUUID();

    const a = await deposit(token, '100', key);
    const b = await deposit(other.token, '100', key);

    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.body.id).not.toBe(b.body.id);
  });
});

describe('before the wallet exists', () => {
  it('GET /wallet and deposits answer 404 WALLET_NOT_FOUND', async () => {
    const { userId, token } = await newUser();
    // The relay provisions the wallet right after sign up; removing it puts the user back in the moment before.
    await activeWallet(token);
    await t.db.deleteFrom('operations').where('initiated_by', '=', userId).execute();
    await t.db.deleteFrom('wallets').where('user_id', '=', userId).execute();

    expectError(await t.request({ method: 'GET', url: '/wallet', token }), 404, 'WALLET_NOT_FOUND');
    expectError(await deposit(token, '100'), 404, 'WALLET_NOT_FOUND');
  });
});
