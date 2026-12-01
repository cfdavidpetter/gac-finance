import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp, uniqueEmail } from './support.js';

let replicaA: TestApp;
let replicaB: TestApp;
let redis: Redis;

beforeAll(async () => {
  // Two API instances against the same Redis, like two replicas behind a load balancer.
  [replicaA, replicaB] = await Promise.all([startApp(), startApp()]);
  redis = new Redis(process.env.REDIS_URL!);
});

afterAll(async () => {
  await redis?.quit();
  await Promise.all([replicaA?.close(), replicaB?.close()]);
});

const wrongSignIn = (app: TestApp, ip: string) =>
  app.request({ method: 'POST', url: '/auth/signin', body: { email: uniqueEmail(), password: 'Wrong12345' }, ip });

describe('rate limit counters in Redis', () => {
  it('are shared between API instances', async () => {
    const ip = '198.51.100.10';
    for (let i = 0; i < 5; i++) expect((await wrongSignIn(replicaA, ip)).status).toBe(401);
    for (let i = 0; i < 5; i++) expect((await wrongSignIn(replicaB, ip)).status).toBe(401);

    expect((await wrongSignIn(replicaA, ip)).status).toBe(429);
    expect((await wrongSignIn(replicaB, ip)).status).toBe(429);
  });

  it('always expire with the policy window', async () => {
    const ip = '198.51.100.20';
    await wrongSignIn(replicaA, ip);

    const key = 'gac:rate-limit:signin:198.51.100.20';
    expect(await redis.get(key)).toBe('1');
    const ttl = await redis.pttl(key);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60_000);
  });
});

describe('without Redis', () => {
  it('sign in keeps working (fail open)', async () => {
    const previous = process.env.REDIS_URL;
    process.env.REDIS_URL = 'redis://127.0.0.1:1';
    const app = await startApp();
    process.env.REDIS_URL = previous;

    try {
      for (let i = 0; i < 12; i++) expect((await wrongSignIn(app, '198.51.100.30')).status).toBe(401);
    } finally {
      await app.close();
    }
  });
});
