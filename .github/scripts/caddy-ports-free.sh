#!/usr/bin/env bash
# The pre-check of server-install.yml (#416): fails when a listener on 80 or 443 would stop Docker from publishing
# Caddy's ports, and names it with `docker ps -a`. Arguments: the addresses Caddy publishes on (TIMETABLE_LISTEN,
# TIMETABLE_LISTEN_2); none means every address, as on a real server.
#   .github/scripts/caddy-ports-free.sh                       any listener on 80 or 443 conflicts
#   .github/scripts/caddy-ports-free.sh 127.0.0.1 10.1.0.4    only a wildcard listener or one on these addresses
# On Linux a wildcard bind (0.0.0.0, [::]) fails while any socket listens on the same port, and a bind to one
# address fails while a wildcard listener holds the port; listeners on other single addresses do not conflict.
set -euo pipefail

binds=("$@")
listeners="$(sudo ss -Hltunp '( sport = :80 or sport = :443 )')"
echo "listeners on 80 and 443 (Caddy publishes on: ${binds[*]:-every address}):"
echo "${listeners:-(none)}"

conflicts=""
while read -r _netid _state _recv _send local _peer users; do
  [[ -n "${local:-}" ]] || continue
  addr="${local%:*}"; addr="${addr#[}"; addr="${addr%]}"; addr="${addr%%%*}"; addr="${addr#::ffff:}"
  conflict=0
  if [[ "${#binds[@]}" -eq 0 ]]; then
    conflict=1
  else
    case "$addr" in 0.0.0.0 | :: | '*') conflict=1 ;; esac
    for bind in "${binds[@]}"; do
      if [[ "$addr" = "$bind" ]]; then conflict=1; fi
    done
  fi
  # Who holds it, also when it does not conflict, so a new listener of the runner shows what it is.
  grep -o 'pid=[0-9]*' <<<"${users:-}" | cut -d= -f2 | sort -u | while read -r pid; do
    echo "holder of $local: pid $pid, unit $(ps -o unit= -p "$pid" || echo '-'), $(ps -o user=,args= -p "$pid" || echo gone)"
  done
  if [[ "$conflict" = 1 ]]; then conflicts+="$_netid $_state $_recv $_send $local $_peer ${users:-}"$'\n'; fi
done <<<"$listeners"

if [[ -n "$conflicts" ]]; then
  echo "::error::80 or 443 is taken before the installation:"
  printf '%s' "$conflicts"
  docker ps -a
  exit 1
fi
echo "no listener conflicts with the addresses Caddy publishes on"
