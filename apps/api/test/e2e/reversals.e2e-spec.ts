import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectError, grantRealmRole, KeycloakCleaner, startApp, type TestApp, walletActions } from './support.js';

let t: TestApp;
const keycloak = new KeycloakCleaner();
const { readyUser, deposit, balanceOf, signIn } = walletActions(() => t, keycloak);
let operatorToken: string;

beforeAll(async () => {
  t = await startApp();
  const operator = await readyUser({ firstName: 'Olga', lastName: 'Operadora' });
  await grantRealmRole(operator.email, 'wallet-operator');
  operatorToken = await signIn(operator.email);
});

afterAll(async () => {
  await keycloak.cleanup();
  await t?.close();
});

function transfer(token: string, recipientId: string, amountCents: string) {
  return t.request({
    method: 'POST',
    url: '/wallet/transfers',
    token,
    body: { recipientId, amountCents },
    headers: { 'idempotency-key': randomUUID() },
  });
}

/** `null` sends no Idempotency-Key. */
function reverse(token: string, operationId: string, idempotencyKey: string | null = randomUUID()) {
  return t.request({
    method: 'POST',
    url: `/wallet/operations/${operationId}/reversal`,
    token,
    headers: idempotencyKey ? { 'idempotency-key': idempotencyKey } : {},
  });
}

function operatorReverse(token: string, operationId: string, body: unknown = { reason: 'Duplicated by a client bug' }, idempotencyKey = randomUUID()) {
  return t.request({
    method: 'POST',
    url: `/admin/operations/${operationId}/reversal`,
    token,
    body,
    headers: { 'idempotency-key': idempotencyKey },
  });
}

function activity(token: string) {
  return t.request({ method: 'GET', url: '/wallet/activity', token });
}

async function ledgerTransaction(id: string) {
  const res = await fetch(`${process.env.LEDGER_URL}/v2/${process.env.LEDGER_NAME}/transactions/${id}`);
  return ((await res.json()) as { data: { reverted: boolean; postings: { source: string; destination: string; amount: number }[] } }).data;
}

/** A sender with R$ 100,00 who sent R$ 25,00 to a recipient. */
async function sentTransfer() {
  const sender = await readyUser({ firstName: 'Ana', lastName: 'Souza' });
  const recipient = await readyUser({ firstName: 'Bruno', lastName: 'Lima' });
  expect((await deposit(sender.token, '10000')).status).toBe(201);
  const sent = await transfer(sender.token, recipient.userId, '2500');
  expect(sent.status).toBe(201);
  return { sender, recipient, transferId: sent.body.id as string };
}

describe('POST /wallet/operations/:id/reversal (the user)', () => {
  it('gives a transfer back to the sender, with the ledger marking the original as reverted', async () => {
    const { sender, recipient, transferId } = await sentTransfer();

    const res = await reverse(sender.token, transferId);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      type: 'REVERSAL',
      status: 'POSTED',
      amountCents: '2500',
      currency: 'BRL',
      reversesOperationId: transferId,
      createdAt: expect.any(String),
    });
    expect(await balanceOf(sender.token)).toBe('10000');
    expect(await balanceOf(recipient.token)).toBe('0');

    const [original] = await t.db.selectFrom('operations').selectAll().where('id', '=', transferId).execute();
    const [reversal] = await t.db.selectFrom('operations').selectAll().where('id', '=', res.body.id).execute();
    expect(original!.status).toBe('POSTED');
    expect(reversal).toMatchObject({ source_wallet_id: recipient.walletId, destination_wallet_id: sender.walletId, forced: false });
    expect((await ledgerTransaction(original!.ledger_transaction_id!)).reverted).toBe(true);
    expect((await ledgerTransaction(reversal!.ledger_transaction_id!)).postings).toEqual([
      { source: `users:${recipient.walletId}:wallet`, destination: `users:${sender.walletId}:wallet`, amount: 2500, asset: 'BRL/2' },
    ]);
  });

  it('gives a deposit back to where it came from', async () => {
    const user = await readyUser();
    const made = await deposit(user.token, '3000');

    const res = await reverse(user.token, made.body.id);

    expect(res.status).toBe(201);
    expect(await balanceOf(user.token)).toBe('0');
  });

  it('refuses with REVERSAL_NOT_COVERED when the recipient already spent it, and nothing moves', async () => {
    const { sender, recipient, transferId } = await sentTransfer();
    const third = await readyUser();
    expect((await transfer(recipient.token, third.userId, '1000')).status).toBe(201);

    expectError(await reverse(sender.token, transferId), 422, 'REVERSAL_NOT_COVERED');
    expect(await balanceOf(sender.token)).toBe('7500');
    expect(await balanceOf(recipient.token)).toBe('1500');
  });

  it('a second reversal is OPERATION_ALREADY_REVERSED; the same key returns the first one, money moved once', async () => {
    const { sender, transferId } = await sentTransfer();
    const key = randomUUID();
    const first = await reverse(sender.token, transferId, key);
    expect(first.status).toBe(201);

    const retry = await reverse(sender.token, transferId, key);
    expect(retry.status).toBe(201);
    expect(retry.body).toEqual(first.body);
    expectError(await reverse(sender.token, transferId), 409, 'OPERATION_ALREADY_REVERSED');
    expect(await balanceOf(sender.token)).toBe('10000');
  });

  it("the recipient cannot reverse it, and nobody sees someone else's operation: OPERATION_NOT_FOUND", async () => {
    const { recipient, transferId } = await sentTransfer();
    const stranger = await readyUser();
    expectError(await reverse(recipient.token, transferId), 404, 'OPERATION_NOT_FOUND');
    expectError(await reverse(stranger.token, transferId), 404, 'OPERATION_NOT_FOUND');
    expectError(await reverse(stranger.token, randomUUID()), 404, 'OPERATION_NOT_FOUND');
  });

  it('a reversal cannot be reversed: OPERATION_NOT_REVERSIBLE', async () => {
    const { sender, transferId } = await sentTransfer();
    const reversal = await reverse(sender.token, transferId);
    expectError(await reverse(sender.token, reversal.body.id), 422, 'OPERATION_NOT_REVERSIBLE');
  });

  it('needs an Idempotency-Key, a uuid and a token', async () => {
    const { sender, transferId } = await sentTransfer();
    expectError(await reverse(sender.token, transferId, null), 400, 'VALIDATION_ERROR');
    expectError(await reverse(sender.token, 'not-a-uuid'), 400, 'VALIDATION_ERROR');
    expect((await t.request({ method: 'POST', url: `/wallet/operations/${transferId}/reversal` })).status).toBe(401);
  });

  it('shows in the activity of both sides; the original is marked reversed and no longer reversible', async () => {
    const { sender, recipient, transferId } = await sentTransfer();
    expect((await activity(sender.token)).body.items[0]).toMatchObject({ id: transferId, reversible: true, reversed: false });
    // The recipient cannot reverse what they received.
    expect((await activity(recipient.token)).body.items[0]).toMatchObject({ id: transferId, reversible: false });

    const reversal = await reverse(sender.token, transferId);

    const mine = (await activity(sender.token)).body.items;
    expect(mine[0]).toMatchObject({ id: reversal.body.id, type: 'REVERSAL', direction: 'IN', counterparty: { name: 'Bruno Lima' }, reversible: false });
    expect(mine.find((i: { id: string }) => i.id === transferId)).toMatchObject({ reversed: true, reversible: false });
    const theirs = (await activity(recipient.token)).body.items;
    expect(theirs[0]).toMatchObject({ id: reversal.body.id, type: 'REVERSAL', direction: 'OUT', counterparty: { name: 'Ana Souza' } });
  });
});

describe('POST /admin/operations/:id/reversal (an operator)', () => {
  it('gives back a transfer already spent, leaving the recipient negative until a deposit covers it', async () => {
    const { sender, recipient, transferId } = await sentTransfer();
    const third = await readyUser();
    expect((await transfer(recipient.token, third.userId, '2000')).status).toBe(201);

    const res = await operatorReverse(operatorToken, transferId, { reason: 'Fraud reported by the sender' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ type: 'REVERSAL', status: 'POSTED', reversesOperationId: transferId });
    expect(await balanceOf(sender.token)).toBe('10000');
    expect(await balanceOf(recipient.token)).toBe('-2000');
    const [reversal] = await t.db.selectFrom('operations').selectAll().where('id', '=', res.body.id).execute();
    expect(reversal).toMatchObject({ forced: true, description: 'Fraud reported by the sender' });

    // Negative: cannot send; the next deposit pays the debt first.
    expectError(await transfer(recipient.token, third.userId, '1'), 422, 'INSUFFICIENT_BALANCE');
    expect((await deposit(recipient.token, '3000')).status).toBe(201);
    expect(await balanceOf(recipient.token)).toBe('1000');

    // Both sides see it, with the reason, though neither started it.
    expect((await activity(recipient.token)).body.items).toContainEqual(
      expect.objectContaining({ id: res.body.id, direction: 'OUT', description: 'Fraud reported by the sender' }),
    );
    expect((await activity(sender.token)).body.items[0]).toMatchObject({ id: res.body.id, direction: 'IN' });
  });

  it("does not show in the operator's own activity", async () => {
    const { transferId } = await sentTransfer();
    const res = await operatorReverse(operatorToken, transferId);
    const ids = (await activity(operatorToken)).body.items.map((i: { id: string }) => i.id);
    expect(ids).not.toContain(res.body.id);
  });

  it('a user without the role gets 403 FORBIDDEN', async () => {
    const { sender, transferId } = await sentTransfer();
    expectError(await operatorReverse(sender.token, transferId), 403, 'FORBIDDEN');
    expect(await balanceOf(sender.token)).toBe('7500');
  });

  it('needs a reason', async () => {
    const { transferId } = await sentTransfer();
    expectError(await operatorReverse(operatorToken, transferId, {}), 400, 'VALIDATION_ERROR');
    expectError(await operatorReverse(operatorToken, transferId, { reason: 'x' }), 400, 'VALIDATION_ERROR');
  });

  it('cannot reverse what the user already reversed', async () => {
    const { sender, transferId } = await sentTransfer();
    expect((await reverse(sender.token, transferId)).status).toBe(201);
    expectError(await operatorReverse(operatorToken, transferId), 409, 'OPERATION_ALREADY_REVERSED');
  });
});
