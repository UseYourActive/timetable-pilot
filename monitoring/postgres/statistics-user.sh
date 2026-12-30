#!/bin/sh
# Creates the user `statistics` of the exporters in both databases (#316); the service statistics-user of compose.yaml
# runs it at every start with the profile `monitoring`, so a changed password is taken over. The user may read the
# statistics of PostgreSQL (pg_read_all_stats) and no table. Everything is created in the maintenance database
# `postgres`: the databases of the application and their backups stay exactly as they are.
set -eu
if [ -z "${STATISTICS_PASSWORD:-}" ]; then
  # A server updated by the scripts of a release before #316 has no password yet; its next update writes one.
  echo "STATISTICS_PASSWORD is not set: no statistics user, the numbers of the databases stay empty" >&2
  exit 0
fi

# setup <host> <administrator> <password>
setup() {
  export PGHOST="$1" PGUSER="$2" PGPASSWORD="$3" PGDATABASE=postgres PGCONNECT_TIMEOUT=5
  export PGOPTIONS="-c client_min_messages=warning"
  # The first start of PostgreSQL answers its health check over the socket before it listens on the network.
  tries=0
  until pg_isready -q; do
    tries=$((tries + 1)); [ "$tries" -lt 60 ] || { echo "$1 does not answer" >&2; exit 1; }
    sleep 1
  done
  psql -qX -v ON_ERROR_STOP=1 <<'SQL'
\getenv password STATISTICS_PASSWORD
SELECT 'CREATE ROLE statistics' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'statistics') \gexec
ALTER ROLE statistics WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT
  CONNECTION LIMIT 5 PASSWORD :'password';
ALTER ROLE statistics SET default_transaction_read_only = on;
ALTER ROLE statistics SET statement_timeout = '10s';
GRANT pg_read_all_stats TO statistics;
-- Statistics of the queries only where the library was loaded at the start of the server.
SELECT current_setting('shared_preload_libraries') LIKE '%pg_stat_statements%' AS loaded \gset
\if :loaded
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
\endif
SQL
  echo "$1: user statistics is ready"
}

setup db "$DB_USER" "$DB_PASSWORD"
if [ "$(psql -qXAt -c "SELECT count(*) FROM pg_extension WHERE extname = 'pg_stat_statements'")" = 0 ] ||
   ! psql -qXAt -c 'SELECT count(*) FROM pg_stat_statements' >/dev/null 2>&1; then
  echo "db runs without pg_stat_statements: no slowest queries. Start with COMPOSE_PROFILES=monitoring, not only --profile" >&2
fi
setup keycloak-db "$KEYCLOAK_DB_USER" "$KEYCLOAK_DB_PASSWORD"
