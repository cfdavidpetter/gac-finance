import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFetch } from '@/test/fake-api';
import { sessionCookies, TEST_API_URL, useTestServerEnv } from '@/test/server-env';
import { GET as search } from './route';

const results = { items: [{ id: 'u2', name: 'Maria Souza', maskedEmail: 'ma•••@gmail.com' }] };

async function get(query: string) {
  return search(new NextRequest(`http://web.test/api/users/search${query}`, { headers: { cookie: await sessionCookies() } }));
}

beforeEach(() => {
  useTestServerEnv();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GET /api/users/search', () => {
  it('passes only the query text to the API and relays the results', async () => {
    const api = fakeFetch().reply({ status: 200, body: results });

    const res = await get('?q=Jo%C3%A3o%20%26%20Maria&other=1');

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual(results);
    expect(api.calls[0]).toMatchObject({ url: `${TEST_API_URL}/users/search?q=Jo%C3%A3o%20%26%20Maria`, headers: { authorization: 'Bearer access-1' } });
  });

  it('sends an empty query when there is none, for the API to refuse', async () => {
    const api = fakeFetch().reply({ status: 400, body: { statusCode: 400, traceId: 't', errors: [{ code: 'VALIDATION_ERROR', message: 'q' }] } });
    const res = await get('');
    expect(res.status).toBe(400);
    expect(api.calls[0]?.url).toBe(`${TEST_API_URL}/users/search?q=`);
  });
});
