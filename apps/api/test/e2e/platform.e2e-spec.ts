import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './support.js';

let t: TestApp;

beforeAll(async () => {
  t = await startApp();
});

afterAll(async () => {
  await t?.close();
});

describe('health', () => {
  it('GET /health/live is public and answers ok', async () => {
    const res = await t.request({ method: 'GET', url: '/health/live' });
    expect(res).toMatchObject({ status: 200, body: { status: 'ok' } });
  });

  it('GET /health/ready checks the database', async () => {
    const res = await t.request({ method: 'GET', url: '/health/ready' });
    expect(res).toMatchObject({ status: 200, body: { status: 'ok', checks: { database: 'up' } } });
  });
});

describe('error envelope and trace id', () => {
  it('unknown routes return the standard envelope with NOT_FOUND', async () => {
    const res = await t.request({ method: 'GET', url: '/does-not-exist', headers: { authorization: 'Bearer x' } });
    // The guard runs only on matched routes, so this is a plain 404.
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ statusCode: 404, errors: [{ code: 'NOT_FOUND' }] });
  });

  it('reuses a well-formed x-trace-id from the caller and generates one otherwise', async () => {
    const traced = await t.request({ method: 'GET', url: '/me', headers: { 'x-trace-id': 'bff-trace-12345' } });
    expect(traced.headers['x-trace-id']).toBe('bff-trace-12345');
    expect(traced.body.traceId).toBe('bff-trace-12345');

    const invalid = await t.request({ method: 'GET', url: '/me', headers: { 'x-trace-id': 'bad id with spaces' } });
    // Generated in the W3C trace id format, so tracing can adopt it.
    expect(invalid.headers['x-trace-id']).toMatch(/^[0-9a-f]{32}$/);
  });
});
