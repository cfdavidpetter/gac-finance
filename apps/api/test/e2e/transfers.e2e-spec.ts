import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectError, KeycloakCleaner, startApp, type TestApp, walletActions } from './support.js';

let t: TestApp;
const keycloak = new KeycloakCleaner();
const { readyUser, deposit, balanceOf } = walletActions(() => t, keycloak);

beforeAll(async () => {
  t = await startApp();
});

afterAll(async () => {
  await keycloak.cleanup();
  await t?.close();
});

/** `null` sends no Idempotency-Key. */
function transfer(
  token: string,
  body: { recipientId?: unknown; amountCents?: unknown; description?: unknown },
  idempotencyKey: string | null = randomUUID(),
) {
  return t.request({
    method: 'POST',
    url: '/wallet/transfers',
    token,
    body,
    headers: idempotencyKey ? { 'idempotency-key': idempotencyKey } : {},
  });
}

function activity(token: string) {
  return t.request({ method: 'GET', url: '/wallet/activity', token });
}

/** Takes a wallet below zero straight in the ledger, as an operator's reversal would. */
async function forceBalanceDown(walletId: string, cents: number) {
  const res = await fetch(`${process.env.LEDGER_URL}/v2/${process.env.LEDGER_NAME}/transactions?force=true`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ postings: [{ source: `users:${walletId}:wallet`, destination: 'world', amount: cents, asset: 'BRL/2' }] }),
  });
  expect(res.status).toBe(200);
}

/** A name nobody else in the run has, so searches find exactly who the test created. */
function uniqueSurname(): string {
  return `Zx${randomUUID().replace(/[\d-]/g, '').slice(0, 10)}`;
}

describe('POST /wallet/transfers', () => {
  it('moves the money: 201 POSTED, the sender goes down and the recipient goes up', async () => {
    const ana = await readyUser();
    const bruno = await readyUser({ firstName: 'Bruno', lastName: 'Lima' });
    await deposit(ana.token, '10000');

    const res = await transfer(ana.token, { recipientId: bruno.userId, amountCents: '2500', description: 'Almoço' });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      type: 'TRANSFER',
      status: 'POSTED',
      amountCents: '2500',
      currency: 'BRL',
      reversesOperationId: null,
      createdAt: expect.any(String),
    });
    expect(await balanceOf(ana.token)).toBe('7500');
    expect(await balanceOf(bruno.token)).toBe('2500');

    const row = await t.db.selectFrom('operations').selectAll().where('id', '=', res.body.id).executeTakeFirstOrThrow();
    expect(row).toMatchObject({
      type: 'TRANSFER',
      status: 'POSTED',
      source_wallet_id: ana.walletId,
      destination_wallet_id: bruno.walletId,
      initiated_by: ana.userId,
      description: 'Almoço',
    });
  });

  it('refuses more than the balance: 422 INSUFFICIENT_BALANCE, nothing recorded, nothing moved', async () => {
    const ana = await readyUser();
    const bruno = await readyUser();
    await deposit(ana.token, '1000');

    expectError(await transfer(ana.token, { recipientId: bruno.userId, amountCents: '1001' }), 422, 'INSUFFICIENT_BALANCE');

    const rows = await t.db.selectFrom('operations').select('id').where('initiated_by', '=', ana.userId).where('type', '=', 'TRANSFER').execute();
    expect(rows).toEqual([]);
    expect(await balanceOf(ana.token)).toBe('1000');
    expect(await balanceOf(bruno.token)).toBe('0');
  });

  it('with a negative balance, transfers wait until a deposit covers the debt and the amount', async () => {
    const ana = await readyUser();
    const bruno = await readyUser();
    await forceBalanceDown(ana.walletId, 8_000);
    expect(await balanceOf(ana.token)).toBe('-8000');

    expectError(await transfer(ana.token, { recipientId: bruno.userId, amountCents: '5000' }), 422, 'INSUFFICIENT_BALANCE');

    // The deposit adds to the negative balance: -80,00 + 130,00 = 50,00.
    await deposit(ana.token, '13000');
    expect(await balanceOf(ana.token)).toBe('5000');
    expect((await transfer(ana.token, { recipientId: bruno.userId, amountCents: '5000' })).status).toBe(201);
    expect(await balanceOf(ana.token)).toBe('0');
  });

  it('concurrent transfers never spend more than the balance: the ledger refuses the extra ones', async () => {
    const ana = await readyUser();
    const bruno = await readyUser();
    await deposit(ana.token, '10000');

    const results = await Promise.all(Array.from({ length: 5 }, () => transfer(ana.token, { recipientId: bruno.userId, amountCents: '4000' })));

    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 201, 422, 422, 422]);
    for (const refused of results.filter((r) => r.status === 422)) expect(refused.body.errors[0].code).toBe('INSUFFICIENT_BALANCE');
    expect(await balanceOf(ana.token)).toBe('2000');
    expect(await balanceOf(bruno.token)).toBe('8000');
  });

  it('the same Idempotency-Key returns the same transfer and moves the money once', async () => {
    const ana = await readyUser();
    const bruno = await readyUser();
    await deposit(ana.token, '1000');
    const key = randomUUID();

    const first = await transfer(ana.token, { recipientId: bruno.userId, amountCents: '300' }, key);
    const retry = await transfer(ana.token, { recipientId: bruno.userId, amountCents: '300' }, key);

    expect(retry.status).toBe(201);
    expect(retry.body).toEqual(first.body);
    expect(await balanceOf(bruno.token)).toBe('300');
    expectError(await transfer(ana.token, { recipientId: bruno.userId, amountCents: '400' }, key), 422, 'IDEMPOTENCY_KEY_REUSED');
  });

  describe('who can receive', () => {
    let ana: Awaited<ReturnType<typeof readyUser>>;

    beforeAll(async () => {
      ana = await readyUser();
      await deposit(ana.token, '1000');
    });

    it('refuses a transfer to yourself: 422 SELF_TRANSFER_NOT_ALLOWED', async () => {
      expectError(await transfer(ana.token, { recipientId: ana.userId, amountCents: '100' }), 422, 'SELF_TRANSFER_NOT_ALLOWED');
    });

    it('refuses an unknown recipient: 404 RECIPIENT_NOT_FOUND', async () => {
      expectError(await transfer(ana.token, { recipientId: randomUUID(), amountCents: '100' }), 404, 'RECIPIENT_NOT_FOUND');
    });
  });

  describe('validation', () => {
    let ana: Awaited<ReturnType<typeof readyUser>>;
    let bruno: Awaited<ReturnType<typeof readyUser>>;

    beforeAll(async () => {
      [ana, bruno] = await Promise.all([readyUser(), readyUser()]);
      await deposit(ana.token, '1000');
    });

    it.each([
      ['zero', '0'],
      ['above R$ 50.000,00', '5000001'],
    ])('refuses an amount %s: 400 INVALID_AMOUNT', async (_, amountCents) => {
      expectError(await transfer(ana.token, { recipientId: bruno.userId, amountCents }), 400, 'INVALID_AMOUNT');
    });

    it('accepts R$ 0,01', async () => {
      expect((await transfer(ana.token, { recipientId: bruno.userId, amountCents: '1' })).status).toBe(201);
    });

    it.each([
      ['a description over 140 characters', { amountCents: '100', description: 'a'.repeat(141) }],
      ['a decimal amount', { amountCents: '1.50' }],
      ['a recipient that is not an id', { amountCents: '100', recipientId: 'bruno@gac.dev' }],
    ])('refuses %s: 400 VALIDATION_ERROR', async (_, body) => {
      expectError(await transfer(ana.token, { recipientId: bruno.userId, ...body }), 400, 'VALIDATION_ERROR');
    });

    it('requires an Idempotency-Key', async () => {
      expectError(await transfer(ana.token, { recipientId: bruno.userId, amountCents: '100' }, null), 400, 'VALIDATION_ERROR');
    });

    it('requires authentication', async () => {
      const res = await t.request({
        method: 'POST',
        url: '/wallet/transfers',
        body: { recipientId: bruno.userId, amountCents: '100' },
        headers: { 'idempotency-key': randomUUID() },
      });
      expectError(res, 401, 'MISSING_TOKEN');
    });
  });
});

describe('GET /wallet/activity', () => {
  it('shows each side its own view: who sent, who received, the message', async () => {
    const ana = await readyUser({ firstName: 'Ana', lastName: 'Souza' });
    const bruno = await readyUser({ firstName: 'Bruno', lastName: 'Lima' });
    await deposit(ana.token, '10000');
    await transfer(ana.token, { recipientId: bruno.userId, amountCents: '2500', description: 'Almoço' });

    const anaView = await activity(ana.token);
    expect(anaView.status).toBe(200);
    expect(anaView.body.items).toEqual([
      expect.objectContaining({ type: 'TRANSFER', direction: 'OUT', status: 'POSTED', amountCents: '2500', counterparty: { name: 'Bruno Lima' }, description: 'Almoço' }),
      expect.objectContaining({ type: 'DEPOSIT', direction: 'IN', status: 'POSTED', amountCents: '10000', counterparty: null }),
    ]);

    // Bruno sees the transfer he received, never Ana's deposit.
    const brunoView = await activity(bruno.token);
    expect(brunoView.body.items).toEqual([
      expect.objectContaining({ type: 'TRANSFER', direction: 'IN', amountCents: '2500', counterparty: { name: 'Ana Souza' }, description: 'Almoço' }),
    ]);
  });

  it('shows the last 3, newest first', async () => {
    const ana = await readyUser();
    for (let i = 1; i <= 4; i++) await deposit(ana.token, String(100 * i));

    const { body } = await activity(ana.token);

    expect(body.items).toHaveLength(3);
    expect(body.items[0].amountCents).toBe('400');
    expect(body.items[2].amountCents).toBe('200');
  });

  it('requires authentication', async () => {
    expectError(await t.request({ method: 'GET', url: '/wallet/activity' }), 401, 'MISSING_TOKEN');
  });
});

describe('GET /users/search', () => {
  const search = (token: string, q: string) => t.request({ method: 'GET', url: `/users/search?q=${encodeURIComponent(q)}`, token });

  it('finds by name and surname in any order, without accents, with the email masked', async () => {
    const surname = uniqueSurname();
    const me = await readyUser();
    const joao = await readyUser({ firstName: 'João', lastName: surname }, `joao.${surname.toLowerCase()}@gac.dev`);

    for (const q of [`joao ${surname}`, `${surname} JOÃO`, surname.toLowerCase()]) {
      const res = await search(me.token, q);
      expect(res.status).toBe(200);
      expect(res.body.items).toEqual([{ id: joao.userId, name: `João ${surname}`, maskedEmail: 'jo•••@gac.dev' }]);
    }
  });

  it('finds by email, still masked', async () => {
    const surname = uniqueSurname();
    const me = await readyUser();
    const email = `${surname.toLowerCase()}@gac.dev`;
    await readyUser({ firstName: 'Carla', lastName: 'Dias' }, email);

    const { body } = await search(me.token, email);
    expect(body.items).toEqual([expect.objectContaining({ name: 'Carla Dias', maskedEmail: `${email.slice(0, 2)}•••@gac.dev` })]);
    expect(JSON.stringify(body)).not.toContain(email);
  });

  it('never lists the caller and returns at most 5', async () => {
    const surname = uniqueSurname();
    const [me] = await Promise.all(Array.from({ length: 7 }, () => readyUser({ firstName: 'Ana', lastName: surname })));

    const { body } = await search(me!.token, surname);

    expect(body.items).toHaveLength(5);
    expect(body.items.map((i: { id: string }) => i.id)).not.toContain(me!.userId);
  });

  it('treats % and _ as plain characters', async () => {
    const me = await readyUser();
    expect((await search(me.token, '%%%')).body.items).toEqual([]);
    expect((await search(me.token, '___')).body.items).toEqual([]);
  });

  it('refuses a query under 3 characters: 400 VALIDATION_ERROR', async () => {
    const me = await readyUser();
    expectError(await search(me.token, 'ab'), 400, 'VALIDATION_ERROR');
  });

  it('limits searches per user: 429 after 30 in a minute, other users unaffected', async () => {
    const [me, other] = await Promise.all([readyUser(), readyUser()]);
    // Each request comes from a different IP: the limit follows the user, not the address.
    for (let i = 0; i < 30; i++) expect((await search(me.token, 'maria')).status).toBe(200);

    const blocked = await search(me.token, 'maria');
    expectError(blocked, 429, 'TOO_MANY_REQUESTS');
    expect(blocked.headers['retry-after']).toMatch(/^\d+$/);
    expect((await search(other.token, 'maria')).status).toBe(200);
  });

  it('requires authentication', async () => {
    expectError(await t.request({ method: 'GET', url: '/users/search?q=maria' }), 401, 'MISSING_TOKEN');
  });
});
