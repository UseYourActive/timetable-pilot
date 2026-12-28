#!/usr/bin/env bash
# Dumps both databases (timetable and keycloak) into BACKUP_DIR and prints the path of the timetable dump
# (#170). Run daily by timetable-backup.timer and by update.sh before every update.
#   backup.sh [label]     label defaults to daily; dumps older than TIMETABLE_BACKUP_DAYS (14) are removed
. "$(dirname "$(readlink -f "$0")")/lib.sh"

label="${1:-daily}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"; chmod 700 "$BACKUP_DIR"
dir="$OPT_DIR/current"; version="$(cat "$STATE_FILE")"

dump_one() { # service database user
  local out="$BACKUP_DIR/$stamp-$label-$2.dump"
  compose_in "$dir" "${version#v}" exec -T "$1" pg_dump -U "$3" -d "$2" -Fc > "$out.tmp"
  [ -s "$out.tmp" ] || die "empty dump of $2"
  mv "$out.tmp" "$out"; echo "$out"
}
keycloak_dump="$(dump_one keycloak-db keycloak "$(setting KEYCLOAK_DB_USER)")"
timetable_dump="$(dump_one db timetable "$(setting POSTGRES_USER)")"
log "saved $timetable_dump and $keycloak_dump"
# The age of the last backup for the monitoring (#318): node-exporter reads this file; written whole or not at all.
mkdir -p "$METRICS_DIR"
printf '# HELP timetable_backup_last_success_timestamp_seconds When both databases were last dumped.\n# TYPE timetable_backup_last_success_timestamp_seconds gauge\ntimetable_backup_last_success_timestamp_seconds %s\n' \
  "$(date +%s)" > "$METRICS_DIR/backup.prom.tmp"
chmod 644 "$METRICS_DIR/backup.prom.tmp"; mv "$METRICS_DIR/backup.prom.tmp" "$METRICS_DIR/backup.prom"

find "$BACKUP_DIR" -name '*.dump' -mtime +"${TIMETABLE_BACKUP_DAYS:-14}" -delete
echo "$timetable_dump"
