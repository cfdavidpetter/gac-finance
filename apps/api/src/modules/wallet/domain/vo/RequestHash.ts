import { createHash } from 'node:crypto';
import { ValueObject } from '@gac/core';

/** Fingerprint of a request body, to tell a retry (same body) from a reused idempotency key (different body). */
export class RequestHash extends ValueObject<string> {
  private constructor(value: string) {
    super(value);
  }

  /** Keys are sorted, so the same fields in another order give the same hash. */
  static of(fields: Record<string, string>): RequestHash {
    const canonical = JSON.stringify(Object.keys(fields).sort().map((key) => [key, fields[key]]));
    return new RequestHash(createHash('sha256').update(canonical).digest('hex'));
  }

  static restore(value: string): RequestHash {
    return new RequestHash(value);
  }
}
