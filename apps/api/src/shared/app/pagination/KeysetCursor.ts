import { InvalidValueException } from '@gac/core';

/** Where a page ended: the next page starts right after this row, in the newest-first order of (created_at, id). */
export type KeysetPosition = { createdAt: Date; id: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Opaque to the client: it only sends back what it got. */
export const KeysetCursor = {
  encode(position: KeysetPosition): string {
    return Buffer.from(JSON.stringify({ t: position.createdAt.toISOString(), id: position.id })).toString('base64url');
  },

  decode(cursor: string): KeysetPosition {
    let parsed: { t?: unknown; id?: unknown };
    try {
      parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    } catch {
      throw new InvalidValueException('invalid cursor');
    }
    const createdAt = typeof parsed?.t === 'string' ? new Date(parsed.t) : null;
    if (!createdAt || Number.isNaN(createdAt.getTime()) || typeof parsed.id !== 'string' || !UUID.test(parsed.id)) {
      throw new InvalidValueException('invalid cursor');
    }
    return { createdAt, id: parsed.id };
  },
};
