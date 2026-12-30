#!/usr/bin/env bash
# Tests caddy-ports-free.sh (#416) against real listeners started with sudo; needs 80 and 443 free.
#   .github/scripts/caddy-ports-free.test.sh
set -uo pipefail
check="$(dirname "$0")/caddy-ports-free.sh"
ip="$(hostname -I | awk '{print $1}')"
failed=0

# expect <exit code> <listener address> <port> [addresses Caddy publishes on...]
expect() {
  local want="$1" listen="$2" port="$3"; shift 3
  sudo python3 -m http.server "$port" --bind "$listen" >/dev/null 2>&1 &
  for _ in $(seq 1 20); do sudo ss -Hltn "( sport = :$port )" | grep -q . && break; sleep 0.2; done
  "$check" "$@"; local got=$?
  sudo pkill -f "^python3 -m http[.]server $port --bind" || true
  for _ in $(seq 1 20); do sudo ss -Hltn "( sport = :$port )" | grep -q . || break; sleep 0.2; done
  if [[ "$got" = "$want" ]]; then echo "ok: $listen:$port, Caddy on '${*:-every address}' -> exit $got"
  else echo "FAILED: $listen:$port, Caddy on '${*:-every address}' -> exit $got, expected $want"; failed=1; fi
}

if "$check" 127.0.0.1 "$ip"; then echo "ok: no listener -> exit 0"; else echo "FAILED: no listener"; failed=1; fi
# The runner's outbound-proxy: a conflict for a wildcard publish, none for publishing on 127.0.0.1 and the host.
expect 1 127.0.0.2 443
expect 0 127.0.0.2 443 127.0.0.1 "$ip"
# What would really stop Caddy with the CI addresses.
expect 1 0.0.0.0 443 127.0.0.1 "$ip"
expect 1 :: 443 127.0.0.1 "$ip"
expect 1 127.0.0.1 443 127.0.0.1 "$ip"
expect 1 "$ip" 443 127.0.0.1 "$ip"
expect 1 "$ip" 80 127.0.0.1 "$ip"
expect 1 0.0.0.0 80 127.0.0.1 "$ip"
exit "$failed"
