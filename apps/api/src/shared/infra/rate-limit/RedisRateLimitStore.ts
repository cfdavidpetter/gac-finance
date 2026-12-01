import { Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { Redis } from 'ioredis';
import { type RateLimitHit, RateLimitStore } from './RateLimitStore.js';

// Increment and expiry in one atomic step: a key can never be left without a TTL (which would block forever).
const HIT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { count, ttl }
`;

/** Counter shared by every API instance. */
export class RedisRateLimitStore extends RateLimitStore implements OnModuleInit, OnApplicationShutdown {
  private static readonly CONNECT_WAIT_MS = 3_000;
  private readonly logger = new Logger('RedisRateLimitStore');
  private lastError?: string;

  constructor(
    private readonly redis: Redis,
    private readonly prefix = 'gac:rate-limit:',
    private readonly now: () => number = Date.now,
  ) {
    super();
    redis.on('error', (error: Error) => {
      if (error.message === this.lastError) return;
      this.lastError = error.message;
      this.logger.warn(`redis unavailable: ${error.message}`);
    });
    redis.on('ready', () => {
      this.lastError = undefined;
    });
  }

  static fromUrl(url: string): RedisRateLimitStore {
    return new RedisRateLimitStore(
      new Redis(url, {
        // Fail fast instead of queueing: the guard lets the request through when Redis is down.
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
        commandTimeout: 500,
      }),
    );
  }

  /** Waits for the connection at boot, so the first requests are counted. Never blocks the boot for long. */
  async onModuleInit(): Promise<void> {
    const isReady = () => this.redis.status === 'ready';
    if (isReady()) return;
    const ready = new Promise<void>((resolve) => this.redis.once('ready', () => resolve()));
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, RedisRateLimitStore.CONNECT_WAIT_MS).unref());
    await Promise.race([ready, timeout]);
    if (!isReady()) this.logger.warn('redis not ready at boot: rate limit skipped until it connects');
  }

  async hit(key: string, windowMs: number): Promise<RateLimitHit> {
    const [count, ttl] = (await this.redis.eval(HIT_SCRIPT, 1, `${this.prefix}${key}`, windowMs)) as [number, number];
    return { count, resetAt: this.now() + ttl };
  }

  async onApplicationShutdown(): Promise<void> {
    await this.redis.quit().catch(() => this.redis.disconnect());
  }
}
