import { KeysetCursor, type KeysetPosition } from './KeysetCursor.js';

export type Page<T> = { items: T[]; nextCursor: string | null };

/** How many rows to read for a page: one more tells whether there is a next one. */
export function rowsFor(pageSize: number): number {
  return pageSize + 1;
}

/** The page out of rows read with `rowsFor(pageSize)`. The next page starts after its last item. */
export function pageOf<T extends KeysetPosition>(rows: T[], pageSize: number): Page<T> {
  const items = rows.slice(0, pageSize);
  const last = items.at(-1);
  return { items, nextCursor: rows.length > pageSize && last ? KeysetCursor.encode(last) : null };
}
