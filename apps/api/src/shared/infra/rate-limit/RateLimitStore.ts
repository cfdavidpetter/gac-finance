export type RateLimitHit = { count: number; resetAt: number };

/** Counts hits per key in fixed windows. */
export abstract class RateLimitStore {
  abstract hit(key: string, windowMs: number): Promise<RateLimitHit>;
}

/** Single-process store, used when no Redis is configured (tests, quick local runs). */
export class InMemoryRateLimitStore extends RateLimitStore {
  private static readonly SWEEP_THRESHOLD = 10_000;
  private readonly windows = new Map<string, RateLimitHit>();

  constructor(private readonly now: () => number = Date.now) {
    super();
  }

  async hit(key: string, windowMs: number): Promise<RateLimitHit> {
    const now = this.now();
    const current = this.windows.get(key);
    if (current && current.resetAt > now) {
      current.count += 1;
      return { ...current };
    }

    if (this.windows.size >= InMemoryRateLimitStore.SWEEP_THRESHOLD) this.sweep(now);
    const fresh = { count: 1, resetAt: now + windowMs };
    this.windows.set(key, fresh);
    return { ...fresh };
  }

  get size(): number {
    return this.windows.size;
  }

  private sweep(now: number): void {
    for (const [key, window] of this.windows) {
      if (window.resetAt <= now) this.windows.delete(key);
    }
  }
}
