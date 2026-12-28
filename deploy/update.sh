#!/usr/bin/env bash
# Installs the newest release (or the one given) and returns to the running one when the health check
# fails (#170, ADR 0017). Run hourly by timetable-update.timer; the server fetches, GitHub needs no key.
#   update.sh            newest release of TIMETABLE_REPO, nothing to do when it already runs
#   update.sh v1.2.0     that release
# Migrations only go forward: before every update both databases are dumped, and a return restores both
# databases from that dump, so the older server and Keycloak find the schema they know. Changes made between
# the dump and the return are lost; with a failed health check nobody could make any.
. "$(dirname "$(readlink -f "$0")")/lib.sh"

[ "$(id -u)" = 0 ] || die "run as root"
exec 9>"$OPT_DIR/update.lock"; flock -n 9 || { log "another update runs"; exit 0; }

target="${1:-}"
[ -n "$target" ] || target="$(latest_release)" || die "cannot read the newest release of $TIMETABLE_REPO"
[ -n "$target" ] && [ "$target" != null ] || { log "no release published yet"; exit 0; }
current="$(cat "$STATE_FILE" 2>/dev/null || true)"
if [ "$target" = "$current" ] && [ -z "${TIMETABLE_FORCE:-}" ]; then log "$current runs already"; exit 0; fi
# A release that failed once is not tried every hour again; the next release (or TIMETABLE_FORCE=1) is.
if [ -z "${1:-}" ] && [ "$target" = "$(cat "$OPT_DIR/failed" 2>/dev/null || true)" ] && [ -z "${TIMETABLE_FORCE:-}" ]; then
  log "$target failed before; waiting for the next release"; exit 0
fi

image_version() { echo "${1#v}"; }
# Starts a release and checks it. The client is restarted in between: its nginx looks up the addresses of server and
# auth once, at its own start, and after a restore stopped them the two can come back with each other's address (#605).
start_and_check() {
  compose_in "$1" "$2" up -d --wait --wait-timeout "${TIMETABLE_WAIT_TIMEOUT:-600}" --remove-orphans \
    && compose_in "$1" "$2" restart client \
    && healthy
}
ensure_settings
new_dir="$(fetch_release "$target")"
write_realm "$new_dir"

if [ "${TIMETABLE_PULL:-1}" = 1 ]; then
  compose_in "$new_dir" "$(image_version "$target")" pull --quiet || die "images of $target cannot be pulled; $current keeps running"
fi

dump=""
if [ -n "$current" ]; then
  dump="$("$OPT_DIR/current/deploy/backup.sh" "before-$target")" || die "backup before $target failed; $current keeps running"
fi

log "starting $target (running: ${current:-none})"
# The monitoring (#318) runs only when it is switched on and the memory is enough; otherwise its containers go first.
if monitoring_on; then
  log "with monitoring"
else
  log "without monitoring: $MONITORING_WHY"
  remove_monitoring "$new_dir" "$(image_version "$target")" || log "the monitoring could not be removed; see the lines above"
fi
if start_and_check "$new_dir" "$(image_version "$target")"; then
  ln -sfn "$new_dir" "$OPT_DIR/current"
  echo "$target" > "$STATE_FILE"
  log "$target runs"
  docker image prune -af --filter "until=168h" >/dev/null 2>&1 || true
  exit 0
fi

log "$target failed its health check"
compose_in "$new_dir" "$(image_version "$target")" logs --tail 50 server export auth client >&2 || true
if [ -z "$current" ]; then die "first installation of $target failed"; fi

log "returning to $current"
old_dir="$OPT_DIR/releases/$current"
compose_in "$old_dir" "$(image_version "$current")" stop server export auth keycloak client proxy || true
if [ -n "$dump" ]; then
  "$old_dir/deploy/restore.sh" "$dump" timetable
  "$old_dir/deploy/restore.sh" "${dump%-timetable.dump}-keycloak.dump" keycloak
fi
start_and_check "$old_dir" "$(image_version "$current")" || die "$current does not answer after the return either"
echo "$current" > "$STATE_FILE"
echo "$target" > "$OPT_DIR/failed"
log "$current runs again; $target was skipped"
exit 2
