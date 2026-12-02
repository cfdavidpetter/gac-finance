// Kysely table types. Keep in sync with prisma/schema.prisma.
import type { ColumnType, Generated } from 'kysely';

type Timestamp = ColumnType<Date, Date | string, Date | string>;

export interface UsersTable {
  id: string;
  subject: string;
  email: string;
  first_name: string;
  last_name: string;
  search_text: string;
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
  trace_context: ColumnType<Record<string, string> | null, string | null, string | null>;
}

export interface WalletsTable {
  id: string;
  user_id: string;
  currency: string;
  status: string;
  version: Generated<number>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

/** pg returns BIGINT as a string; it is written as a string too, so no precision is lost. */
type BigIntColumn = ColumnType<string, string, string>;

export interface OperationsTable {
  id: string;
  type: string;
  status: string;
  amount_cents: BigIntColumn;
  currency: string;
  source_wallet_id: string | null;
  destination_wallet_id: string | null;
  reverses_operation_id: string | null;
  forced: Generated<boolean>;
  initiated_by: string;
  idempotency_key: string;
  request_hash: string;
  ledger_transaction_id: string | null;
  failure_code: string | null;
  failure_message: string | null;
  description: string | null;
  version: Generated<number>;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface DB {
  users: UsersTable;
  outbox_events: OutboxEventsTable;
  wallets: WalletsTable;
  operations: OperationsTable;
}
