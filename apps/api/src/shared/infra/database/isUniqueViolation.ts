const UNIQUE_VIOLATION = '23505';

/** Postgres unique violation on the given constraint (index name). */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  const e = error as { code?: unknown; constraint?: unknown };
  return e?.code === UNIQUE_VIOLATION && e.constraint === constraint;
}
