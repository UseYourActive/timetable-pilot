#!/usr/bin/env bash
# The containers of the monitoring in server-install.yml (#318), without a list of names: the services come from the
# Compose files of the installed release, so one that joins the profile `monitoring` later is checked too.
#   .github/scripts/monitoring-containers.sh on     every service of the profile runs; one that only sets something up has ended with 0
#   .github/scripts/monitoring-containers.sh off    only services outside the profile have a container, also a stopped one
# Run as root: it reads /etc/timetable/timetable.env.
set -euo pipefail
want="${1:?on or off}"
dir="$(readlink -f /opt/timetable/current)"
config() {
  TIMETABLE_VERSION=check docker compose --project-name timetable --env-file /etc/timetable/timetable.env \
    --project-directory "$dir" -f "$dir/compose.yaml" -f "$dir/deploy/compose.server.yaml" "$@" config --services | sort
}
application="$(config)"
monitoring="$(comm -13 <(echo "$application") <(config --profile monitoring))"
[[ -n "$monitoring" ]] || { echo "the profile monitoring has no service"; exit 1; }
containers() { docker ps "$@" --filter label=com.docker.compose.project=timetable --format '{{.Label "com.docker.compose.service"}}' | sort -u; }

# statistics-user (#316) ends once the user exists; every other service restarts, so it is never seen as ended.
done_or_running() { { containers; containers -a --filter status=exited --filter exited=0; } | sort -u; }

case "$want" in
  on) wrong="$(comm -23 <(echo "$monitoring") <(done_or_running))"; what="does not run" ;;
  off) wrong="$(comm -13 <(echo "$application") <(containers -a))"; what="is still there" ;;
  *) echo "on or off, not $want"; exit 2 ;;
esac
if [[ -n "$wrong" ]]; then echo "monitoring should be $want, but $what:" $wrong; exit 1; fi
echo "monitoring $want, checked:" $monitoring
