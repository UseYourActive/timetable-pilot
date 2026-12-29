# shellcheck shell=bash disable=SC2034
# Shared by install.sh, update.sh, backup.sh and restore.sh (#170, ADR 0017). Sourced, not run.
# Layout on the server:
#   /etc/timetable/timetable.env        generated passwords and settings, root only (chmod 600)
#   /etc/timetable/timetable-realm.json the realm with the generated client secrets and first administrator
#   /opt/timetable/releases/<version>/  compose.yaml, deploy/, keycloak/realm and the sample data/ of one release tag
#   /opt/timetable/current              symlink to the running release
#   /opt/timetable/sample               how far sample.sh got with the example (#353); "done=yes" once finished
#   /var/backups/timetable/             daily dumps and the dump taken before every update
#   /var/lib/timetable/metrics/         backup.prom: when the last backup succeeded, read by node-exporter (#318)
set -euo pipefail

TIMETABLE_REPO="${TIMETABLE_REPO:-UseYourActive/timetable-pilot}"
ETC_DIR="${TIMETABLE_ETC_DIR:-/etc/timetable}"
OPT_DIR="${TIMETABLE_OPT_DIR:-/opt/timetable}"
BACKUP_DIR="${TIMETABLE_BACKUP_DIR:-/var/backups/timetable}"
METRICS_DIR="${TIMETABLE_METRICS_DIR:-/var/lib/timetable/metrics}"
ENV_FILE="$ETC_DIR/timetable.env"
STATE_FILE="$OPT_DIR/version"

log() { printf '%s timetable: %s\n' "$(date -u +%FT%TZ)" "$*" >&2; }
die() { log "ERROR: $*"; exit 1; }

# Reads one setting from timetable.env without sourcing the whole file into the shell.
setting() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1; }

# Docker's own log files (#474): at most DOCKER_LOG_MAX_FILE files of DOCKER_LOG_MAX_SIZE for each container. The driver
# has to stay json-file: the collector reads /var/lib/docker/containers/*/*-json.log (monitoring/collector/collector.yaml).
DOCKER_LOG_MAX_SIZE=10m
DOCKER_LOG_MAX_FILE=3
DOCKER_CONFIG_FILE="${TIMETABLE_DOCKER_CONFIG_FILE:-/etc/docker/daemon.json}"

# Writes the log limits into the configuration of the Docker daemon, keeps every other key, and restarts Docker only
# when a setting changed. Containers that exist already keep their old settings until they are created again.
limit_docker_logs() {
  local file="$DOCKER_CONFIG_FILE" old='{}' new
  if [ -e "$file" ]; then
    # An empty file is an empty configuration, as for Docker itself.
    old="$(jq -es 'if length == 0 then {} elif length == 1 and (.[0] | type) == "object" then .[0]
                   else error("not one JSON object") end' "$file")" ||
      die "$file is not valid JSON; it was left as it is and Docker was not restarted. Correct it and install again"
  fi
  new="$(jq --arg size "$DOCKER_LOG_MAX_SIZE" --arg files "$DOCKER_LOG_MAX_FILE" \
    '. * {"log-driver": "json-file", "log-opts": {"max-size": $size, "max-file": $files}}' <<<"$old")" ||
    die "cannot add the log limits to $file"
  if jq -en --argjson old "$old" --argjson new "$new" '$old == $new' >/dev/null; then return 0; fi

  mkdir -p "$(dirname "$file")"
  rm -f "$file.new" "$file.before"
  # Copied first, so the new file keeps the owner and the rights of the old one.
  if [ -e "$file" ]; then cp -p "$file" "$file.before"; cp -p "$file" "$file.new"; fi
  printf '%s\n' "$new" > "$file.new"
  mv "$file.new" "$file"
  if ! systemctl restart docker; then
    # Back to the old file: Docker runs again, and the next installation tries again instead of finding nothing to do.
    if [ -e "$file.before" ]; then mv "$file.before" "$file"; else rm -f "$file"; fi
    systemctl reset-failed docker || true
    systemctl restart docker || true
    die "Docker does not start with the log limits in $file; the file is as it was before (journalctl -u docker)"
  fi
  rm -f "$file.before"
  log "Docker keeps at most $DOCKER_LOG_MAX_FILE log files of $DOCKER_LOG_MAX_SIZE for each container ($file)"
}

# Settings that came after a server was installed (#318); written once, with the default, so an update of an older
# installation finds them as a new installation would.
ensure_settings() {
  _add_setting() { grep -q "^$1=" "$ENV_FILE" || { printf '%s=%s\n' "$1" "$2" >> "$ENV_FILE"; log "added $1 to $ENV_FILE"; }; }
  _add_setting GRAFANA_ADMIN_PASSWORD "$(openssl rand -hex 24)"
  _add_setting STATISTICS_PASSWORD "$(openssl rand -hex 24)"
  _add_setting TIMETABLE_MONITORING 1
  _add_setting TIMETABLE_MONITORING_MIN_MB "$MONITORING_MIN_MB"
}

# The written limit (#318, docs/operations/server.md): the application needs up to 1.5 GB, the monitoring at most
# its limits of 1.4 GB, the system and Docker about 0.5 GB. A "4 GB" machine reports a little less than 4096 MB.
MONITORING_MIN_MB=3500

# Whether the monitoring runs (#318): TIMETABLE_MONITORING=1 and at least TIMETABLE_MONITORING_MIN_MB of memory.
# MONITORING_WHY says why not.
monitoring_on() {
  local need have
  if [ "$(setting TIMETABLE_MONITORING)" = 0 ]; then MONITORING_WHY="TIMETABLE_MONITORING=0"; return 1; fi
  need="$(setting TIMETABLE_MONITORING_MIN_MB)"; need="${need:-$MONITORING_MIN_MB}"
  have=$(( $(sed -n 's/^MemTotal: *\([0-9]*\) kB$/\1/p' /proc/meminfo) / 1024 ))
  if [ "$have" -lt "$need" ]; then MONITORING_WHY="$have MB of memory, less than the $need MB it needs"; return 1; fi
  MONITORING_WHY=""
}

# docker compose for one release directory and one image version, with the profile monitoring when it is on.
# The profile is given as COMPOSE_PROFILES, which compose.yaml also reads: only then db counts its queries and Keycloak
# has metrics (#316).
compose_in() {
  local dir="$1" version="$2" profiles=""; shift 2
  if monitoring_on; then profiles=monitoring; fi
  COMPOSE_PROFILES="$profiles" TIMETABLE_VERSION="$version" docker compose --project-name timetable --env-file "$ENV_FILE" \
    --project-directory "$dir" -f "$dir/compose.yaml" -f "$dir/deploy/compose.server.yaml" "$@"
}

# The services of the profile monitoring, one per line, read from the Compose files of the release, so a service that
# joins the profile later is covered without a list here. The same answer whether the monitoring is on or off.
monitoring_services() {
  compose_in "$1" "$2" --profile monitoring config --format json |
    jq -r '.services | to_entries[] | select(.value.profiles // [] | index("monitoring")) | .key'
}

# Stops and removes the containers of the monitoring; its volumes stay for the day it is switched on again.
# `up --remove-orphans` does not do it: a service of an inactive profile is no orphan.
remove_monitoring() {
  local names services=()
  names="$(monitoring_services "$1" "$2")" || return 1
  [ -n "$names" ] || return 0  # `rm` without a name would remove every container of the application
  mapfile -t services <<<"$names"
  compose_in "$1" "$2" --profile monitoring rm -sf "${services[@]}" >&2
}

# The tag of the newest release, read without any key (public repository).
latest_release() {
  curl -fsSL -H 'Accept: application/vnd.github+json' \
    "https://api.github.com/repos/$TIMETABLE_REPO/releases/latest" | jq -r '.tag_name'
}

# Puts the files of a release tag into releases/<tag>. TIMETABLE_SOURCE_DIR (CI) copies a checkout instead.
fetch_release() {
  local tag="$1" dir="$OPT_DIR/releases/$1"
  if [ -f "$dir/compose.yaml" ] && [ -z "${TIMETABLE_SOURCE_DIR:-}" ]; then echo "$dir"; return; fi
  rm -rf "$dir.tmp"; mkdir -p "$dir.tmp/deploy" "$dir.tmp/keycloak/realm" "$dir.tmp/data/synthetic"
  if [ -n "${TIMETABLE_SOURCE_DIR:-}" ]; then
    cp "$TIMETABLE_SOURCE_DIR/compose.yaml" "$dir.tmp/"
    cp "$TIMETABLE_SOURCE_DIR"/deploy/* "$dir.tmp/deploy/"
    cp "$TIMETABLE_SOURCE_DIR/keycloak/realm/timetable-realm.json" "$dir.tmp/keycloak/realm/"
    cp "$TIMETABLE_SOURCE_DIR/data/ai-sit.json" "$dir.tmp/data/"
    cp "$TIMETABLE_SOURCE_DIR/data/synthetic/students.csv" "$dir.tmp/data/synthetic/"
    cp "$TIMETABLE_SOURCE_DIR/data/synthetic/exam-session-regular.json" "$dir.tmp/data/synthetic/"
    cp -r "$TIMETABLE_SOURCE_DIR/monitoring" "$dir.tmp/"
  else
    local raw="https://raw.githubusercontent.com/$TIMETABLE_REPO/$tag" f
    for f in compose.yaml deploy/compose.server.yaml deploy/lib.sh deploy/install.sh deploy/update.sh \
             deploy/backup.sh deploy/restore.sh deploy/sample.sh keycloak/realm/timetable-realm.json \
             data/ai-sit.json data/synthetic/students.csv data/synthetic/exam-session-regular.json; do
      curl -fsSL "$raw/$f" -o "$dir.tmp/$f"
    done
    # The configuration of the monitoring (#318): a directory whose dashboards change, so from the archive of the tag.
    curl -fsSL "https://codeload.github.com/$TIMETABLE_REPO/tar.gz/refs/tags/$tag" |
      tar -xz -C "$dir.tmp" --strip-components=1 --wildcards '*/monitoring/*'
  fi
  chmod +x "$dir.tmp"/deploy/*.sh
  rm -rf "$dir"; mv "$dir.tmp" "$dir"
  echo "$dir"
}

# Writes the realm of a release with the secrets of this server and the first administrator.
# Keycloak imports it only on the first start; later starts keep the realm as it is.
write_realm() {
  local dir="$1" out="$ETC_DIR/timetable-realm.json"
  jq --arg auth "$(setting AUTH_CLIENT_SECRET)" --arg export "$(setting EXPORT_CLIENT_SECRET)" \
     --arg user "$(setting TIMETABLE_ADMIN_USER)" --arg password "$(setting TIMETABLE_ADMIN_PASSWORD)" \
     --arg email "$(setting TIMETABLE_ADMIN_USER)@$(setting TIMETABLE_DOMAIN)" '
    .clients |= map(if .clientId == "timetable-auth" then .secret = $auth
                    elif .clientId == "timetable-export" then .secret = $export else . end)
    | .users = [{username: $user, enabled: true, email: $email, emailVerified: true,
                 firstName: "Timetable", lastName: "Administrator", realmRoles: ["admin", "staff"],
                 credentials: [{type: "password", value: $password, temporary: false}]}]
  ' "$dir/keycloak/realm/timetable-realm.json" > "$out.tmp"
  chmod 644 "$out.tmp"; mv "$out.tmp" "$out"
}

# The health check from outside the containers: HTTPS through the proxy up to the server and the auth service.
# Both services answer /q/health/ready, so it cannot tell whether the client's nginx reaches the right one (#605).
# Two more addresses can, each answered by one service only and with 404 by the other: GET /api/timetables (public,
# 200 from the server) and POST /auth/refresh without a cookie (401 from the auth service). The refresh sends no user
# name or password, never reaches Keycloak and does not count as a failed login.
healthy() {
  local domain insecure=()
  domain="$(setting TIMETABLE_DOMAIN)"
  [ "${TIMETABLE_INSECURE_TLS:-0}" = 1 ] && insecure=(-k)
  # _answers <status> <path> [curl options]: whether the path answers with exactly this status.
  _answers() {
    local want="$1" path="$2"; shift 2
    [ "$(curl -s "${insecure[@]}" --max-time 5 --resolve "$domain:443:127.0.0.1" -o /dev/null -w '%{http_code}' \
      "$@" "https://$domain$path" 2>/dev/null)" = "$want" ]
  }
  local i
  for i in $(seq 1 "${TIMETABLE_HEALTH_TRIES:-30}"); do
    if _answers 200 /q/health/ready && _answers 200 / \
       && _answers 200 /api/timetables && _answers 401 /auth/refresh -X POST; then
      return 0
    fi
    sleep 5
  done
  return 1
}
