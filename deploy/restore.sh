#!/usr/bin/env bash
# Restores one database from a dump of backup.sh (#170, docs/operations/restore.md).
#   restore.sh /var/backups/timetable/<stamp>-daily-timetable.dump timetable
#   restore.sh /var/backups/timetable/<stamp>-daily-keycloak.dump keycloak
# The services that use the database are stopped first and started again by the next `up`
# (update.sh does that itself; by hand: TIMETABLE_FORCE=1 update.sh "$(cat /opt/timetable/version)"). They stay
# stopped here, because often both databases are restored one after the other. update.sh also restarts the client, whose
# nginx would keep the old addresses of the services, and checks that both services answer through it (#605).
. "$(dirname "$(readlink -f "$0")")/lib.sh"

file="${1:?dump file}"; database="${2:?timetable or keycloak}"
[ -s "$file" ] || die "no dump at $file"
dir="$OPT_DIR/current"; version="$(cat "$STATE_FILE")"
case "$database" in
  timetable) service=db; user="$(setting POSTGRES_USER)"; users=(server export) ;;
  keycloak) service=keycloak-db; user="$(setting KEYCLOAK_DB_USER)"; users=(keycloak auth) ;;
  *) die "unknown database $database" ;;
esac

compose_in "$dir" "${version#v}" stop "${users[@]}" >/dev/null 2>&1 || true
compose_in "$dir" "${version#v}" up -d --wait "$service"
# Recreate the database, then load the dump into the empty one.
compose_in "$dir" "${version#v}" exec -T "$service" psql -q -U "$user" -d postgres -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS $database WITH (FORCE)" -c "CREATE DATABASE $database OWNER \"$user\""
compose_in "$dir" "${version#v}" exec -T "$service" pg_restore -U "$user" -d "$database" --no-owner --exit-on-error < "$file"
log "restored $database from $file"
