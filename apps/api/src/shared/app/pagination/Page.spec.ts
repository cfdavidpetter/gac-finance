import { describe, expect, it } from 'vitest';
import { KeysetCursor } from './KeysetCursor.js';
import { pageOf, rowsFor } from './Page.js';

const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: crypto.randomUUID(), createdAt: new Date(Date.UTC(2026, 11, 2, 12, 0, 0) - i * 1000) }));

describe('pageOf', () => {
  it('reads one row more than the page', () => {
    expect(rowsFor(20)).toBe(21);
  });

  it('with the extra row, cuts it off and points the next page after the last item', () => {
    const read = rows(3);
    const page = pageOf(read, 2);
    expect(page.items).toEqual(read.slice(0, 2));
    expect(KeysetCursor.decode(page.nextCursor!)).toEqual({ createdAt: read[1]!.createdAt, id: read[1]!.id });
  });

  it('without it, is the last page', () => {
    expect(pageOf(rows(2), 2).nextCursor).toBeNull();
    expect(pageOf([], 2)).toEqual({ items: [], nextCursor: null });
  });
});
