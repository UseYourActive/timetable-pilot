#!/usr/bin/env bash
# Scans directories of libraries for known vulnerabilities, as the trivy-action steps did before #280:
# rootfs, vulnerabilities only, HIGH and CRITICAL, only those with a fix, exit code 1 on a finding.
#   tools/ci/trivy-libs.sh --db-only        pulls the pinned image and downloads the database (before the build)
#   tools/ci/trivy-libs.sh DIR [DIR...]     scans each directory; fails when any scan fails or finds something
# Every directory is scanned even after a finding, so the log shows all of them. The database is kept in
# TRIVY_CACHE (default $RUNNER_TEMP/trivy-cache); a scan after --db-only does not download it again.
# The image is the version trivy-action used (v0.77.0), pinned by digest; TRIVY_IMAGE exists for tests.
set -u
image="${TRIVY_IMAGE:-aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36}"
cache="${TRIVY_CACHE:-${RUNNER_TEMP:-/tmp}/trivy-cache}"
mkdir -p "$cache"
# As the runner's user, so the cache and its files stay removable without root.
trivy() { docker run --rm --user "$(id -u):$(id -g)" -e TRIVY_CACHE_DIR=/cache -v "$cache:/cache" "$@"; }

[ $# -ge 1 ] || { echo "usage: $0 --db-only | DIR [DIR...]" >&2; exit 2; }
if [ "$1" = "--db-only" ]; then
  # The vulnerability database and the Java database that identifies jars by their checksum.
  trivy "$image" image --download-db-only --no-progress && trivy "$image" image --download-java-db-only --no-progress
  exit $?
fi

db_flag=()
[ -e "$cache/db/metadata.json" ] && db_flag+=(--skip-db-update)
[ -e "$cache/java-db/metadata.json" ] && db_flag+=(--skip-java-db-update)
failed=0
for dir in "$@"; do
  if [ ! -d "$dir" ]; then
    echo "::error::$dir is no directory; nothing was scanned" >&2
    failed=1; continue
  fi
  echo "== trivy rootfs $dir (HIGH,CRITICAL, fix available)"
  if ! trivy -v "$(cd "$dir" && pwd):/scan:ro" "$image" rootfs --scanners vuln --severity HIGH,CRITICAL \
      --ignore-unfixed --exit-code 1 --no-progress "${db_flag[@]}" /scan; then
    echo "::error::trivy found high or critical vulnerabilities with a fix in $dir, or could not scan it" >&2
    failed=1
  fi
done
exit $failed
