#!/usr/bin/env bash
# First installation on an empty Ubuntu server (#170, ADR 0017). deploy/cloud-init.yaml runs it; by hand:
#   sudo TIMETABLE_DOMAIN=timetable.example.org bash install.sh
# It installs Docker and limits its log files, creates every password on the server, opens 80 and 443, sets up the hourly update and
# the daily backup as systemd timers, starts the newest release (or TIMETABLE_RELEASE) and, unless TIMETABLE_SAMPLE=0,
# publishes the example with made-up students (deploy/sample.sh).
# Running it again keeps the passwords and only installs what is missing.
set -euo pipefail
here="$(dirname "$(readlink -f "$0")")"

[ "$(id -u)" = 0 ] || { echo "run as root" >&2; exit 1; }
: "${TIMETABLE_DOMAIN:?set TIMETABLE_DOMAIN to the public name of this server (or localhost for a test)}"
if [ -n "${TIMETABLE_LISTEN_2:-}" ] && [ -z "${TIMETABLE_LISTEN:-}" ]; then
  echo "TIMETABLE_LISTEN_2 needs TIMETABLE_LISTEN: set the first address too" >&2; exit 1
fi

export DEBIAN_FRONTEND=noninteractive
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1 || ! command -v jq >/dev/null; then
  apt-get update -q
  if ! command -v docker >/dev/null; then
    # Docker's own packages: Compose 2.24 or newer reads `!reset` and inline configs of compose.server.yaml.
    apt-get install -yq ca-certificates curl
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
    . /etc/os-release
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable" \
      > /etc/apt/sources.list.d/docker.list
    apt-get update -q
    apt-get install -yq docker-ce docker-ce-cli containerd.io docker-compose-plugin
  fi
  apt-get install -yq jq curl openssl
fi
. "$here/lib.sh"
# Before the first container is created, so every one gets the limits (#474).
limit_docker_logs
systemctl enable --now docker >/dev/null 2>&1 || true

mkdir -p "$ETC_DIR" "$OPT_DIR/releases" "$BACKUP_DIR" "$METRICS_DIR"
chmod 700 "$ETC_DIR" "$BACKUP_DIR"

# Every password is created here, once, and never leaves the server.
if [ ! -f "$ENV_FILE" ]; then
  secret() { openssl rand -hex 24; }
  umask 077
  cat > "$ENV_FILE" <<EOF
# Created by install.sh on $(date -u +%F). Root only; back it up apart from the server.
TIMETABLE_DOMAIN=$TIMETABLE_DOMAIN
IMAGE_REGISTRY=${IMAGE_REGISTRY:-ghcr.io/useyouractive/timetable-pilot}
TIMETABLE_REALM_FILE=$ETC_DIR/timetable-realm.json
POSTGRES_USER=timetable
POSTGRES_PASSWORD=$(secret)
KEYCLOAK_DB_USER=keycloak
KEYCLOAK_DB_PASSWORD=$(secret)
AUTH_CLIENT_SECRET=$(secret)
EXPORT_CLIENT_SECRET=$(secret)
# The first administrator of the timetable realm; log in with it and give staff their roles.
TIMETABLE_ADMIN_USER=${TIMETABLE_ADMIN_USER:-administrator}
TIMETABLE_ADMIN_PASSWORD=$(secret)
# 1: the installation imports, plans and publishes the sample with made-up students once (deploy/sample.sh, #353).
# 0: the server starts empty. Remove TIMETABLE_EXAMPLE_NUMBERS (written by sample.sh) to hide the note on the page.
TIMETABLE_SAMPLE=${TIMETABLE_SAMPLE:-1}
# Empty: Caddy publishes 80 and 443 on every address, IPv4 and IPv6. One or two addresses limit it to those (#416);
# the CI test sets 127.0.0.1 and the host address, because its runner may hold 127.0.0.2:443.
TIMETABLE_LISTEN=${TIMETABLE_LISTEN:-}
TIMETABLE_LISTEN_2=${TIMETABLE_LISTEN_2:-}
# Monitoring (#318): 1 runs Prometheus, Loki and Grafana beside the application, 0 leaves them out. Below
# TIMETABLE_MONITORING_MIN_MB of memory they are left out as well. Grafana answers on 127.0.0.1:3000 only (SSH tunnel)
# as admin with GRAFANA_ADMIN_PASSWORD.
TIMETABLE_MONITORING=${TIMETABLE_MONITORING:-1}
TIMETABLE_MONITORING_MIN_MB=${TIMETABLE_MONITORING_MIN_MB:-$MONITORING_MIN_MB}
GRAFANA_ADMIN_PASSWORD=$(secret)
# The user \`statistics\` of both databases, with which the monitoring reads their statistics and no table (#316).
STATISTICS_PASSWORD=$(secret)
EOF
  umask 022
  log "passwords created in $ENV_FILE"
fi

# Some cloud images (Oracle's Ubuntu among them) reject everything but 22 in iptables; open 80 and 443.
if command -v iptables >/dev/null && iptables -S INPUT 2>/dev/null | grep -q -- '-j REJECT'; then
  for port in 80 443; do
    iptables -C INPUT -p tcp --dport "$port" -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport "$port" -j ACCEPT
  done
  iptables -C INPUT -p udp --dport 443 -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p udp --dport 443 -j ACCEPT
  command -v netfilter-persistent >/dev/null && netfilter-persistent save >/dev/null 2>&1 || true
fi

# The timers call the scripts of the running release, so an update also updates them.
cat > /etc/systemd/system/timetable-update.service <<EOF
[Unit]
Description=Install the newest timetable release, return to the old one when it is not healthy
After=docker.service network-online.target
Wants=network-online.target
[Service]
Type=oneshot
Environment=TIMETABLE_REPO=$TIMETABLE_REPO
ExecStart=$OPT_DIR/current/deploy/update.sh
SuccessExitStatus=2
EOF
cat > /etc/systemd/system/timetable-update.timer <<'EOF'
[Unit]
Description=Look for a new timetable release every hour
# A release must arrive within an hour (#170): 50 min after the last start, plus at most 5 min of random
# delay and 1 min of accuracy, keeps two checks at most 56 min apart. server-install.yml checks the sum.
[Timer]
OnBootSec=5min
OnUnitActiveSec=50min
RandomizedDelaySec=5min
AccuracySec=1min
Persistent=true
[Install]
WantedBy=timers.target
EOF
cat > /etc/systemd/system/timetable-backup.service <<EOF
[Unit]
Description=Dump the timetable and keycloak databases
After=docker.service
[Service]
Type=oneshot
ExecStart=$OPT_DIR/current/deploy/backup.sh daily
EOF
cat > /etc/systemd/system/timetable-backup.timer <<'EOF'
[Unit]
Description=Daily dump of the timetable databases
[Timer]
OnCalendar=*-*-* 03:30:00
RandomizedDelaySec=15min
Persistent=true
[Install]
WantedBy=timers.target
EOF

release="${TIMETABLE_RELEASE:-}"
[ -n "$release" ] || release="$(latest_release)" || die "cannot read the newest release of $TIMETABLE_REPO"
[ -n "$release" ] && [ "$release" != null ] || die "no release of $TIMETABLE_REPO is published yet"
dir="$(fetch_release "$release")"
"$dir/deploy/update.sh" "$release"
# The example to try (#353). Without it the installation is still complete: sample.sh names what is missing.
"$dir/deploy/sample.sh" || log "installed without the complete example; the lines above say what is missing"

if [ -d /run/systemd/system ]; then
  systemctl daemon-reload
  systemctl enable --now timetable-update.timer timetable-backup.timer
fi
log "installed $release at https://$TIMETABLE_DOMAIN (administrator: see $ENV_FILE)"
