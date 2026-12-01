import { describe, expect, it } from 'vitest';
import { InMemoryRateLimitStore } from './RateLimitStore.js';

describe('InMemoryRateLimitStore', () => {
  it('counts hits per key inside the window', async () => {
    const store = new InMemoryRateLimitStore(() => 1_000);
    expect(await store.hit('a', 60_000)).toEqual({ count: 1, resetAt: 61_000 });
    expect((await store.hit('a', 60_000)).count).toBe(2);
    expect((await store.hit('b', 60_000)).count).toBe(1);
  });

  it('starts a new window after the previous one ends', async () => {
    let now = 0;
    const store = new InMemoryRateLimitStore(() => now);
    await store.hit('a', 1_000);
    await store.hit('a', 1_000);
    now = 1_000;
    expect(await store.hit('a', 1_000)).toEqual({ count: 1, resetAt: 2_000 });
  });

  it('drops expired windows once it grows large', async () => {
    let now = 0;
    const store = new InMemoryRateLimitStore(() => now);
    for (let i = 0; i < 10_000; i++) await store.hit(`k${i}`, 1_000);
    now = 5_000;
    await store.hit('fresh', 1_000);
    expect(store.size).toBe(1);
  });
});
