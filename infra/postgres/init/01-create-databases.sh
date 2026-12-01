#!/usr/bin/env bash
# Runs only once, when the Postgres volume is empty.
# Changed this file? Run `make reset` to recreate the volume.
set -euo pipefail

create_database() {
  local db="$1" user="$2" password="$3"

  psql -v ON_ERROR_STOP=1 \
    --username "$POSTGRES_USER" --dbname postgres \
    -v db="$db" -v user="$user" -v password="$password" <<-'EOSQL'
	CREATE ROLE :"user" WITH LOGIN PASSWORD :'password';
	CREATE DATABASE :"db" OWNER :"user";
	REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
	GRANT ALL PRIVILEGES ON DATABASE :"db" TO :"user";
EOSQL

  echo "database '$db' created with user '$user'"
}

create_database "$APP_DB_NAME" "$APP_DB_USER" "$APP_DB_PASSWORD"
create_database "$KEYCLOAK_DB_NAME" "$KEYCLOAK_DB_USER" "$KEYCLOAK_DB_PASSWORD"
create_database "$LEDGER_DB_NAME" "$LEDGER_DB_USER" "$LEDGER_DB_PASSWORD"
