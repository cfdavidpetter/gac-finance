import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectError, grantRealmRole, KeycloakCleaner, startApp, type TestApp, walletActions } from './support.js';

let t: TestApp;
const keycloak = new KeycloakCleaner();
const { readyUser, deposit, signIn } = walletActions(() => t, keycloak);

beforeAll(async () => {
  t = await startApp();
});

afterAll(async () => {
  await keycloak.cleanup();
  await t?.close();
});

function statement(token: string, query: Record<string, string> = {}) {
  return t.request({ method: 'GET', url: `/wallet/statement?${new URLSearchParams(query)}`, token });
}

function exportCsv(token: string, query: Record<string, string> = {}) {
  return t.request({ method: 'GET', url: `/wallet/statement/export?${new URLSearchParams(query)}`, token });
}

function transfer(token: string, recipientId: string, amountCents: string) {
  return t.request({
    method: 'POST',
    url: '/wallet/transfers',
    token,
    body: { recipientId, amountCents },
    headers: { 'idempotency-key': randomUUID() },
  });
}

/** Moves an operation to another moment, to place it around the edges of a period. */
async function createdAt(operationId: string, instant: string) {
  await t.db.updateTable('operations').set({ created_at: new Date(instant) }).where('id', '=', operationId).execute();
}

async function deposits(token: string, count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const res = await deposit(token, String(100 + i));
    expect(res.status).toBe(201);
    ids.push(res.body.id);
  }
  return ids;
}

describe('GET /wallet/statement', () => {
  it('pages newest first with a cursor; an operation arriving meanwhile shifts nothing', async () => {
    const user = await readyUser();
    const made = await deposits(user.token, 25);

    const first = await statement(user.token);
    expect(first.status).toBe(200);
    expect(first.body.items).toHaveLength(20);
    expect(first.body.items.map((i: { id: string }) => i.id)).toEqual(made.slice(5).reverse());
    expect(first.body.nextCursor).toEqual(expect.any(String));

    // A new deposit lands on top of page one, not inside page two.
    await deposits(user.token, 1);
    const second = await statement(user.token, { cursor: first.body.nextCursor });
    expect(second.body.items.map((i: { id: string }) => i.id)).toEqual(made.slice(0, 5).reverse());
    expect(second.body.nextCursor).toBeNull();
  });

  it('a period is whole days in São Paulo time, both ends included', async () => {
    const user = await readyUser();
    const [before, firstSecond, lastSecond, after] = await deposits(user.token, 4);
    await createdAt(before!, '2026-03-10T02:59:59.999Z'); // 09/03 23:59:59.999 in São Paulo
    await createdAt(firstSecond!, '2026-03-10T03:00:00.000Z'); // 10/03 00:00
    await createdAt(lastSecond!, '2026-03-12T02:59:59.999Z'); // 11/03 23:59:59.999
    await createdAt(after!, '2026-03-12T03:00:00.000Z'); // 12/03 00:00

    const res = await statement(user.token, { from: '2026-03-10', to: '2026-03-11' });

    expect(res.body).toMatchObject({ from: '2026-03-10', to: '2026-03-11' });
    expect(res.body.items.map((i: { id: string }) => i.id)).toEqual([lastSecond, firstSecond]);
  });

  it('without dates, the last 30 days', async () => {
    const user = await readyUser();
    const [old, recent] = await deposits(user.token, 2);
    await createdAt(old!, new Date(Date.now() - 31 * 86_400_000).toISOString());

    const res = await statement(user.token);

    expect(res.body.items.map((i: { id: string }) => i.id)).toEqual([recent]);
  });

  it('totals what came in and went out in the whole period, confirmed only, not just the page', async () => {
    const ana = await readyUser({ firstName: 'Ana', lastName: 'Souza' });
    const bruno = await readyUser({ firstName: 'Bruno', lastName: 'Lima' });
    await deposits(ana.token, 22); // 100 + 101 + ... + 121 = 2431
    expect((await transfer(ana.token, bruno.userId, '500')).status).toBe(201);
    expect((await transfer(ana.token, bruno.userId, '999999')).status).toBe(422); // refused: not recorded
    expect((await transfer(bruno.token, ana.userId, '200')).status).toBe(201);

    const res = await statement(ana.token);

    expect(res.body.items).toHaveLength(20);
    expect(res.body.totals).toEqual({ inCents: String(2431 + 200), outCents: '500' });
  });

  it('shows the same as the activity: what each one did, and what reached them', async () => {
    const ana = await readyUser({ firstName: 'Ana', lastName: 'Souza' });
    const bruno = await readyUser({ firstName: 'Bruno', lastName: 'Lima' });
    const stranger = await readyUser();
    expect((await deposit(ana.token, '10000')).status).toBe(201);
    const sent = await transfer(ana.token, bruno.userId, '2500');

    const operator = await readyUser();
    await grantRealmRole(operator.email, 'wallet-operator');
    const reversal = await t.request({
      method: 'POST',
      url: `/admin/operations/${sent.body.id}/reversal`,
      token: await signIn(operator.email),
      body: { reason: 'Fraude reportada' },
      headers: { 'idempotency-key': randomUUID() },
    });
    expect(reversal.status).toBe(201);

    const brunos = (await statement(bruno.token)).body.items;
    expect(brunos.map((i: { type: string; direction: string }) => `${i.type} ${i.direction}`)).toEqual(['REVERSAL OUT', 'TRANSFER IN']);
    expect(brunos[0]).toMatchObject({ counterparty: { name: 'Ana Souza' }, description: 'Fraude reportada' });
    expect((await statement(ana.token)).body.items[1]).toMatchObject({ id: sent.body.id, reversed: true, reversible: false });
    expect((await statement(stranger.token)).body.items).toEqual([]);
    expect((await statement(operator.token)).body.items).toEqual([]);
  });

  it('refuses an invalid period or cursor, and needs a token', async () => {
    const user = await readyUser();
    expectError(await statement(user.token, { from: '2026-12-02', to: '2026-12-01' }), 400, 'VALIDATION_ERROR');
    expectError(await statement(user.token, { from: '2026-02-30' }), 400, 'VALIDATION_ERROR');
    expectError(await statement(user.token, { from: '2024-01-01', to: '2026-01-01' }), 400, 'VALIDATION_ERROR');
    expectError(await statement(user.token, { cursor: 'garbage' }), 400, 'VALIDATION_ERROR');
    expect((await t.request({ method: 'GET', url: '/wallet/statement' })).status).toBe(401);
  });
});

describe('GET /wallet/statement/export', () => {
  it('downloads the whole period as CSV for Excel pt-BR', async () => {
    const ana = await readyUser({ firstName: 'Ana', lastName: 'Souza' });
    const bruno = await readyUser({ firstName: 'Bruno', lastName: 'Lima' });
    await deposits(ana.token, 21); // R$ 23,10 in all
    expect((await transfer(ana.token, bruno.userId, '1000')).status).toBe(201);

    const res = await exportCsv(ana.token, { from: '2026-11-01', to: new Date().toISOString().slice(0, 10) });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="extrato-2026-11-01-a-\d{4}-\d{2}-\d{2}\.csv"$/);
    const lines = String(res.body).replace(/^\uFEFF/, '').trimEnd().split('\r\n');
    // Not paged: the header and every one of the 22 operations.
    expect(lines).toHaveLength(23);
    expect(lines[0]).toBe('Data;Tipo;Movimento;Contraparte;Descrição;Valor (R$);Situação;ID');
    expect(lines[1]).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2};Transferência;Saída;Bruno Lima;;-10,00;Confirmada;[0-9a-f-]{36}$/);
  });

  it('refuses an invalid period with the JSON error, and needs a token', async () => {
    const user = await readyUser();
    expectError(await exportCsv(user.token, { from: '2026-12-02', to: '2026-12-01' }), 400, 'VALIDATION_ERROR');
    expect((await t.request({ method: 'GET', url: '/wallet/statement/export' })).status).toBe(401);
  });
});
