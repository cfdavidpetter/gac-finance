// Creates a migration from the diff between the existing migrations and schema.prisma.
// Uses `migrate diff` instead of `migrate dev`, so it needs no shadow database (the app user has no CREATEDB).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const name = process.argv[2];
if (!name || !/^[a-z0-9_]+$/.test(name)) {
  console.error('usage: pnpm db:migration:new <snake_case_name>');
  process.exit(1);
}

const dir = 'prisma/migrations';
mkdirSync(dir, { recursive: true });
const hasMigrations = readdirSync(dir).some((f) => /^\d{14}_/.test(f));

const from = hasMigrations ? ['--from-migrations', dir] : ['--from-empty'];
const sql = execFileSync(
  'prisma',
  ['migrate', 'diff', ...from, '--to-schema', 'prisma/schema.prisma', '--script'],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
);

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
