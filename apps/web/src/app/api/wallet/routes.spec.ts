import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { envelope, fakeFetch } from '@/test/fake-api';
import { sessionCookies, TEST_API_URL, tokens, useTestServerEnv } from '@/test/server-env';
import { GET as getActivity } from './activity/route';
import { POST as deposit } from './deposits/route';
import { GET as getWallet } from './route';
import { POST as reverse } from './operations/[id]/reversal/route';
import { GET as exportStatement } from './statement/export/route';
import { GET as getStatement } from './statement/route';
import { POST as transfer } from './transfers/route';

const WEB = 'http://web.test';
const wallet = { id: 'w1', status: 'ACTIVE', currency: 'BRL', balanceCents: '10050' };
const operation = { id: 'op1', type: 'DEPOSIT', status: 'POSTED', amountCents: '100', currency: 'BRL', createdAt: '2026-12-01T12:00:00.000Z' };
const renewed = { ...tokens, accessToken: 'access-2', refreshToken: 'refresh-2' };

function get(cookie?: string) {
  return new NextRequest(`${WEB}/api/wallet`, { headers: cookie ? { cookie } : {} });
}

function post(body: unknown, headers: Record<string, string>, path = '/api/wallet/deposits') {
  return new NextRequest(`${WEB}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** Only the refresh cookie: the access token expired. */
async function refreshCookieOnly(): Promise<string> {
  return (await sessionCookies())
    .split('; ')
    .filter((c) => c.startsWith('gac_rt='))
    .join('; ');
}

beforeEach(() => {
  useTestServerEnv();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GET /api/wallet', () => {
  it('relays the wallet using the access token cookie', async () => {
    const api = fakeFetch().reply({ status: 200, body: wallet });

    const res = await getWallet(get(await sessionCookies()));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual(wallet);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(api.calls[0]).toMatchObject({ url: `${TEST_API_URL}/wallet`, method: 'GET', headers: { authorization: 'Bearer access-1' } });
  });

  it('relays API errors unchanged', async () => {
    fakeFetch().reply({ status: 404, body: envelope(404, 'WALLET_NOT_FOUND') });
    const res = await getWallet(get(await sessionCookies()));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toMatchObject({ errors: [{ code: 'WALLET_NOT_FOUND' }] });
  });

  it('renews an expired access token, retries once and writes the new session', async () => {
    const api = fakeFetch().reply(
      { status: 401, body: envelope(401, 'INVALID_TOKEN') },
      { status: 200, body: renewed },
      { status: 200, body: wallet },
    );

    const res = await getWallet(get(await sessionCookies()));

    expect(res.status).toBe(200);
    expect(api.calls.map((c) => c.url)).toEqual([`${TEST_API_URL}/wallet`, `${TEST_API_URL}/auth/refresh`, `${TEST_API_URL}/wallet`]);
    expect(api.calls[1]?.body).toEqual({ refreshToken: 'refresh-1' });
    expect(api.calls[2]?.headers.authorization).toBe('Bearer access-2');
    expect(res.cookies.get('gac_at')?.value).toBe('access-2');
    expect(res.cookies.get('gac_rt')?.value).toBeTruthy();
  });

  it('renews when only the refresh cookie is left', async () => {
    const api = fakeFetch().reply({ status: 200, body: renewed }, { status: 200, body: wallet });
    const res = await getWallet(get(await refreshCookieOnly()));
    expect(res.status).toBe(200);
    expect(api.calls[0]?.url).toBe(`${TEST_API_URL}/auth/refresh`);
  });

  it('answers 401 and clears the cookies when the session cannot be renewed', async () => {
    fakeFetch().reply({ status: 401, body: envelope(401, 'INVALID_TOKEN') }, { status: 401, body: envelope(401, 'INVALID_REFRESH_TOKEN') });

    const res = await getWallet(get(await sessionCookies()));

    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toMatchObject({ errors: [{ code: 'INVALID_REFRESH_TOKEN' }] });
    expect(res.cookies.get('gac_at')).toMatchObject({ value: '', maxAge: 0 });
    expect(res.cookies.get('gac_rt')).toMatchObject({ value: '', maxAge: 0 });
  });

  it('answers 401 without calling the API when there is no session', async () => {
    const api = fakeFetch();
    const res = await getWallet(get());
    expect(res.status).toBe(401);
    expect(api.calls).toEqual([]);
  });
});

describe('POST /api/wallet/deposits', () => {
  it('forwards the body and the Idempotency-Key, and relays the status (201/202)', async () => {
    const api = fakeFetch().reply({ status: 202, body: { ...operation, status: 'PENDING' } });

    const res = await deposit(post({ amountCents: '100' }, { cookie: await sessionCookies(), 'idempotency-key': 'key-12345678' }));

    expect(res.status).toBe(202);
    expect(api.calls[0]).toMatchObject({
      url: `${TEST_API_URL}/wallet/deposits`,
      method: 'POST',
      body: { amountCents: '100' },
      headers: { authorization: 'Bearer access-1', 'idempotency-key': 'key-12345678' },
    });
  });

  it('keeps the Idempotency-Key on the retry after renewing the session', async () => {
    const api = fakeFetch().reply({ status: 200, body: renewed }, { status: 201, body: operation });
    const res = await deposit(post({ amountCents: '100' }, { cookie: await refreshCookieOnly(), 'idempotency-key': 'key-12345678' }));
    expect(res.status).toBe(201);
    expect(api.calls[1]?.headers['idempotency-key']).toBe('key-12345678');
  });

  it('lets the API refuse a missing Idempotency-Key', async () => {
    const api = fakeFetch().reply({ status: 400, body: envelope(400, 'VALIDATION_ERROR') });
    const res = await deposit(post({ amountCents: '100' }, { cookie: await sessionCookies() }));
    expect(res.status).toBe(400);
    expect(api.calls[0]?.headers['idempotency-key']).toBeUndefined();
  });

  it('answers 400 for a body that is not JSON, without calling the API', async () => {
    const api = fakeFetch();
    const res = await deposit(post('not json', { cookie: await sessionCookies() }));
    expect(res.status).toBe(400);
    expect(api.calls).toEqual([]);
  });
});

describe('POST /api/wallet/transfers', () => {
  const body = { recipientId: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f', amountCents: '2500', description: 'Almoço' };

  it('forwards the body and the Idempotency-Key, and relays the answer', async () => {
    const api = fakeFetch().reply({ status: 201, body: { ...operation, type: 'TRANSFER' } });

    const res = await transfer(post(body, { cookie: await sessionCookies(), 'idempotency-key': 'key-12345678' }, '/api/wallet/transfers'));

    expect(res.status).toBe(201);
    expect(api.calls[0]).toMatchObject({
      url: `${TEST_API_URL}/wallet/transfers`,
      method: 'POST',
      body,
      headers: { authorization: 'Bearer access-1', 'idempotency-key': 'key-12345678' },
    });
  });

  it('relays a refusal for lack of balance unchanged', async () => {
    fakeFetch().reply({ status: 422, body: envelope(422, 'INSUFFICIENT_BALANCE') });
    const res = await transfer(post(body, { cookie: await sessionCookies(), 'idempotency-key': 'key-12345678' }, '/api/wallet/transfers'));
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toMatchObject({ errors: [{ code: 'INSUFFICIENT_BALANCE' }] });
  });

  it('answers 400 for a body that is not JSON, without calling the API', async () => {
    const api = fakeFetch();
    const res = await transfer(post('not json', { cookie: await sessionCookies() }, '/api/wallet/transfers'));
    expect(res.status).toBe(400);
    expect(api.calls).toEqual([]);
  });
});

describe('POST /api/wallet/operations/:id/reversal', () => {
  const params = (id: string) => ({ params: Promise.resolve({ id }) });
  const url = '/api/wallet/operations/op1/reversal';

  it('forwards the operation id and the Idempotency-Key with the session, and answers the API status', async () => {
    const api = fakeFetch().reply({ status: 201, body: { ...operation, type: 'REVERSAL', reversesOperationId: 'op1' } });

    const res = await reverse(post({}, { cookie: await sessionCookies(), 'idempotency-key': 'key-12345678' }, url), params('op1'));

    expect(res.status).toBe(201);
    expect(api.calls[0]).toMatchObject({
      url: `${TEST_API_URL}/wallet/operations/op1/reversal`,
      method: 'POST',
      headers: { authorization: 'Bearer access-1', 'idempotency-key': 'key-12345678' },
    });
  });

  it('an id cannot reach another API path', async () => {
    const api = fakeFetch().reply({ status: 404, body: envelope(404, 'NOT_FOUND') });
    await reverse(post({}, { cookie: await sessionCookies() }, url), params('../../admin/operations/x'));
    expect(api.calls[0]!.url).toBe(`${TEST_API_URL}/wallet/operations/..%2F..%2Fadmin%2Foperations%2Fx/reversal`);
  });

  it('relays a refusal unchanged', async () => {
    fakeFetch().reply({ status: 422, body: envelope(422, 'REVERSAL_NOT_COVERED') });
    const res = await reverse(post({}, { cookie: await sessionCookies(), 'idempotency-key': 'key-12345678' }, url), params('op1'));
    expect(res.status).toBe(422);
    await expect(res.json()).resolves.toMatchObject({ errors: [{ code: 'REVERSAL_NOT_COVERED' }] });
  });
});

describe('GET /api/wallet/statement', () => {
  const statement = { from: '2026-11-01', to: '2026-11-30', items: [], nextCursor: null, totals: { inCents: '0', outCents: '0' } };
  const get = async (query: string, path = '/api/wallet/statement') =>
    new NextRequest(`${WEB}${path}${query}`, { headers: { cookie: await sessionCookies() } });

  it('relays the page, passing only the period and the cursor to the API', async () => {
    const api = fakeFetch().reply({ status: 200, body: statement });

    const res = await getStatement(await get('?from=2026-11-01&to=2026-11-30&cursor=abc&userId=someone-else&limit=9999'));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual(statement);
    expect(api.calls[0]).toMatchObject({
      url: `${TEST_API_URL}/wallet/statement?from=2026-11-01&to=2026-11-30&cursor=abc`,
      headers: { authorization: 'Bearer access-1' },
    });
  });

  it('without parameters, asks for the default period', async () => {
    const api = fakeFetch().reply({ status: 200, body: statement });
    await getStatement(await get(''));
    expect(api.calls[0]!.url).toBe(`${TEST_API_URL}/wallet/statement`);
  });

  it('relays the CSV as a download, with its type and file name', async () => {
    const csv = '\uFEFFData;Tipo\r\n';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(csv, {
        status: 200,
        headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="extrato-2026-11-01-a-2026-11-30.csv"' },
      })),
    );

    const res = await exportStatement(await get('?from=2026-11-01&to=2026-11-30&cursor=ignored', '/api/wallet/statement/export'));

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="extrato-2026-11-01-a-2026-11-30.csv"');
    // Byte for byte: the BOM (EF BB BF) must survive, or Excel garbles the accents.
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(bytes).toEqual(new TextEncoder().encode(csv));
    expect(vi.mocked(fetch).mock.calls[0]![0]).toBe(`${TEST_API_URL}/wallet/statement/export?from=2026-11-01&to=2026-11-30`);
  });

  it('an export refused by the API stays a JSON error', async () => {
    fakeFetch().reply({ status: 400, body: envelope(400, 'VALIDATION_ERROR') });
    const res = await exportStatement(await get('?from=2026-12-02&to=2026-12-01', '/api/wallet/statement/export'));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ errors: [{ code: 'VALIDATION_ERROR' }] });
  });
});

describe('GET /api/wallet/activity', () => {
  it('relays the activity using the session', async () => {
    const items = { items: [{ ...operation, direction: 'IN', counterparty: null, description: null }] };
    const api = fakeFetch().reply({ status: 200, body: items });

    const res = await getActivity(new NextRequest(`${WEB}/api/wallet/activity`, { headers: { cookie: await sessionCookies() } }));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual(items);
    expect(api.calls[0]).toMatchObject({ url: `${TEST_API_URL}/wallet/activity`, headers: { authorization: 'Bearer access-1' } });
  });
});
