import { afterEach, describe, expect, it, vi } from 'vitest';
import { envelope, fakeFetch } from '../test/fake-api';
import { ApiError, postJson } from './http';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('postJson', () => {
  it('posts JSON and returns the parsed body', async () => {
    const api = fakeFetch().reply({ status: 200, body: { ok: true } });
    await expect(postJson('/api/x', { a: 1 })).resolves.toEqual({ ok: true });
    expect(api.calls[0]).toMatchObject({ url: '/api/x', method: 'POST', body: { a: 1 }, headers: { 'content-type': 'application/json' } });
  });

  it('returns undefined for an empty 204', async () => {
    fakeFetch().reply({ status: 204 });
    await expect(postJson('/api/x')).resolves.toBeUndefined();
  });

  it('throws ApiError with the code and trace id of the envelope', async () => {
    fakeFetch().reply({ status: 401, body: envelope(401, 'INVALID_CREDENTIALS', 'Invalid email or password') });
    const error = await postJson('/api/x', {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS', message: 'Invalid email or password', traceId: 'trace-1' });
  });

  it('throws ApiError with status 0 on network failure', async () => {
    fakeFetch().reply(new TypeError('Failed to fetch'));
    await expect(postJson('/api/x')).rejects.toMatchObject({ status: 0, code: undefined });
  });
});
