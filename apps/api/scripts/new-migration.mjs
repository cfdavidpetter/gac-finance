// Creates a migration from the diff between the existing migrations and schema.prisma.
// Prisma replays the migrations in a shadow database to diff them: a throwaway Postgres container is used,
// so the local database state does not matter and the app user needs no CREATEDB.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PostgreSqlContainer } from '@testcontainers/postgresql';

const name = process.argv[2];
if (!name || !/^[a-z0-9_]+$/.test(name)) {
  console.error('usage: pnpm db:migration:new <snake_case_name>');
  process.exit(1);
}

const dir = 'prisma/migrations';
mkdirSync(dir, { recursive: true });
const hasMigrations = readdirSync(dir).some((f) => /^\d{14}_/.test(f));

const shadow = hasMigrations ? await new PostgreSqlContainer('postgres:17-alpine').start() : null;
let sql;
try {
  const from = hasMigrations ? ['--from-migrations', dir] : ['--from-empty'];
  sql = execFileSync('prisma', ['migrate', 'diff', ...from, '--to-schema', 'prisma/schema.prisma', '--script'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, ...(shadow ? { SHADOW_DATABASE_URL: shadow.getConnectionUri() } : {}) },
  });
} finally {
  await shadow?.stop();
}

if (!sql.trim() || /^-- This is an empty migration/.test(sql.trim())) {
  console.log('schema.prisma has no changes');
  process.exit(0);
}

const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
const target = join(dir, `${stamp}_${name}`);
mkdirSync(target);
writeFileSync(join(target, 'migration.sql'), sql);
writeFileSync(join(dir, 'migration_lock.toml'), 'provider = "postgresql"\n');
console.log(`created ${target}/migration.sql`);
