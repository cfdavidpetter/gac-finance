// Kysely table types. Keep in sync with prisma/schema.prisma.
import type { ColumnType, Generated } from 'kysely';

type Timestamp = ColumnType<Date, Date | string, Date | string>;

export interface UsersTable {
  id: string;
  subject: string;
  email: string;
  first_name: string;
  last_name: string;
  version: Generated<number>;
  created_at: Timestamp;
}

export interface OutboxEventsTable {
  id: string;
  type: string;
  payload: ColumnType<unknown, string, string>;
  occurred_on: Timestamp;
  available_at: Generated<Date>;
  published_at: Timestamp | null;
  attempts: Generated<number>;
  last_error: string | null;
}

export interface DB {
  users: UsersTable;
  outbox_events: OutboxEventsTable;
}
