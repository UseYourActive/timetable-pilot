#!/usr/bin/env bash
# The example to try on the online version (#353): imports the sample data/ai-sit.json, plans it, publishes the
# timetable, imports the made-up students of data/synthetic/students.csv (numbers 9921…, no names; questions P3
# and D1 in docs/open-questions.md) and plans and publishes the exam schedule of the synthetic regular session
# data/synthetic/exam-session-regular.json (#407; TIMETABLE_SAMPLE_EXAM_SECONDS, default 60). Everything goes
# through the public API as the first administrator, never into the database. install.sh runs it once;
# TIMETABLE_SAMPLE=0 in timetable.env leaves it out. By hand:
#   sudo /opt/timetable/current/deploy/sample.sh
# It never runs twice: when it has finished (/opt/timetable/sample: done) or the server already holds a dataset it
# did not import, it stops without a change. A run that stopped half way goes on with the dataset and the exam
# session it imported.
# Exit 0 when the example is there or left out, 1 with the missing part named otherwise.
. "$(dirname "$(readlink -f "$0")")/lib.sh"

[ "$(id -u)" = 0 ] || die "run as root"
release_dir="$(dirname "$(dirname "$(readlink -f "$0")")")"
SAMPLE_STATE="$OPT_DIR/sample"
SAMPLE_NAME="Пример: ai-sit.json"
SAMPLE_EXAM_NAME="Пример: изпитна сесия"

# Never fails: on a new installation the state file does not exist yet (an error here under pipefail ended the
# script silently before it imported anything).
state() { [ -f "$SAMPLE_STATE" ] || return 0; sed -n "s/^$1=//p" "$SAMPLE_STATE" | tail -n 1; }
remember() { echo "$1=$2" >> "$SAMPLE_STATE"; }
missing() { log "the example is not complete: $*"; log "run again: sudo $OPT_DIR/current/deploy/sample.sh"; exit 1; }

# Any other unexpected stop still says where it happened and what to run again.
trap 'log "the example is not complete: deploy/sample.sh stopped at line $LINENO"; log "run again: sudo $OPT_DIR/current/deploy/sample.sh"' ERR

if [ "$(setting TIMETABLE_SAMPLE)" = 0 ]; then log "TIMETABLE_SAMPLE=0: the server stays without the example"; exit 0; fi
if [ "$(state "done")" = yes ]; then log "the example was imported before; nothing to do"; exit 0; fi

domain="$(setting TIMETABLE_DOMAIN)"
curl_opts=(-sS --max-time 60 --resolve "$domain:443:127.0.0.1")
[ "${TIMETABLE_INSECURE_TLS:-0}" = 1 ] && curl_opts+=(-k)
base="https://$domain"
token=""

# One request: prints the body, fails with the status and the problem text of the server.
api() {
  local method="$1" path="$2"; shift 2
  local out status
  out="$(mktemp)"
  status="$(curl "${curl_opts[@]}" -o "$out" -w '%{http_code}' -X "$method" -H "Authorization: Bearer $token" "$@" "$base$path")" \
    || { rm -f "$out"; log "$method $path: no answer"; return 1; }
  if [ "${status:0:1}" != 2 ]; then
    log "$method $path: HTTP $status $(jq -r '.detail // .title // empty' "$out" 2>/dev/null || true)"
    rm -f "$out"; return 1
  fi
  cat "$out"; rm -f "$out"
}

login() {
  local session
  session="$(jq -nc --arg username "$(setting TIMETABLE_ADMIN_USER)" --arg password "$(setting TIMETABLE_ADMIN_PASSWORD)" \
    '{$username, $password}' | curl "${curl_opts[@]}" -f -H 'Content-Type: application/json' -d @- "$base/auth/login")" \
    || return 1
  token="$(jq -r '.accessToken' <<<"$session")"
}

login || missing "the administrator cannot log in at $base/auth/login"

# 1. The dataset, unless staff entered data already: then the server is theirs and stays as it is.
dataset="$(state dataset)"
if [ -z "$dataset" ]; then
  existing="$(api GET /api/datasets | jq 'length')" || missing "the datasets cannot be read"
  if [ "$existing" -gt 0 ]; then
    log "the server holds $existing dataset(s) already; the example is left out"
    remember "done" yes
    exit 0
  fi
  dataset="$(api POST "/api/datasets?name=$(jq -rn --arg n "$SAMPLE_NAME" '$n|@uri')" -H 'Content-Type: application/json' \
    --data-binary "@$release_dir/data/ai-sit.json" | jq -r '.id')" || missing "the sample data/ai-sit.json is not imported"
  remember dataset "$dataset"
  log "sample imported as dataset $dataset"
fi

# 2. The timetable: planned once, then published. A run that failed is started again on the next call.
timetable="$(state timetable)"
if [ -z "$timetable" ]; then
  body="$(jq -nc --arg d "$dataset" --argjson s "${TIMETABLE_SAMPLE_SECONDS:-60}" '{datasetId: $d, timeLimitSeconds: $s}')"
  timetable="$(api POST /api/timetables -H 'Content-Type: application/json' -d "$body" | jq -r '.id')" \
    || missing "dataset $dataset is imported, but planning did not start, so no timetable is published"
  log "planning timetable $timetable"
  for _ in $(seq 1 "${TIMETABLE_SAMPLE_WAIT:-120}"); do
    # The access token lasts minutes and planning may take longer: a refused read logs in again.
    status="$(api GET "/api/timetables/$timetable" | jq -r '.status')" || { login || true; status=""; }
    [ "$status" = SOLVING ] || [ -z "$status" ] || break
    sleep 5
  done
  login || missing "the administrator cannot log in again after planning timetable $timetable"
  run="$(api GET "/api/timetables/$timetable")" || missing "timetable $timetable cannot be read"
  if [ "$(jq -r '.status' <<<"$run")" != SOLVED ]; then
    missing "timetable $timetable of dataset $dataset is $(jq -r '.status' <<<"$run"): $(jq -r '.error // "no reason given"' <<<"$run"); nothing is published"
  fi
  log "timetable $timetable solved: $(jq -r '.score // empty' <<<"$run"), $(jq -r '.unassigned // 0' <<<"$run") class(es) without a place"
  remember timetable "$timetable"
fi
if [ "$(state published)" != yes ]; then
  api POST "/api/timetables/$timetable/publish" >/dev/null || missing "timetable $timetable is solved but not published"
  remember published yes
  log "timetable $timetable published"
fi

# 3. The made-up students, and the note with a few of their numbers on the public page.
if [ "$(state students)" != yes ]; then
  api PUT "/api/datasets/$dataset/students" -H 'Content-Type: text/csv; charset=UTF-8' \
    --data-binary "@$release_dir/data/synthetic/students.csv" >/dev/null \
    || missing "timetable $timetable is published, but the made-up students of data/synthetic/students.csv are not imported"
  remember students yes
  log "made-up students imported"
fi
# 4. The example exam schedule (#407): the synthetic regular session, planned by the exam solver and published, so
# the public tab "Изпити" is not empty. Built like step 2; a run that stopped goes on with the recorded session.
exam_session="$(state exam_session)"
if [ -z "$exam_session" ]; then
  exam_session="$(api POST "/api/exam-sessions?name=$(jq -rn --arg n "$SAMPLE_EXAM_NAME" '$n|@uri')" \
    -H 'Content-Type: application/json' --data-binary "@$release_dir/data/synthetic/exam-session-regular.json" \
    | jq -r '.id')" \
    || missing "timetable $timetable is published, but the exam session data/synthetic/exam-session-regular.json is not imported"
  remember exam_session "$exam_session"
  log "exam session imported as $exam_session"
fi
exam_schedule="$(state exam_schedule)"
if [ -z "$exam_schedule" ]; then
  body="$(jq -nc --arg s "$exam_session" --argjson t "${TIMETABLE_SAMPLE_EXAM_SECONDS:-60}" '{sessionId: $s, timeLimitSeconds: $t}')"
  exam_schedule="$(api POST /api/exam-schedules -H 'Content-Type: application/json' -d "$body" | jq -r '.id')" \
    || missing "exam session $exam_session is imported, but exam planning did not start, so no exam schedule is published"
  log "planning exam schedule $exam_schedule"
  for _ in $(seq 1 "${TIMETABLE_SAMPLE_WAIT:-120}"); do
    status="$(api GET "/api/exam-schedules/$exam_schedule" | jq -r '.status')" || { login || true; status=""; }
    [ "$status" = SOLVING ] || [ -z "$status" ] || break
    sleep 5
  done
  login || missing "the administrator cannot log in again after planning exam schedule $exam_schedule"
  run="$(api GET "/api/exam-schedules/$exam_schedule")" || missing "exam schedule $exam_schedule cannot be read"
  if [ "$(jq -r '.status' <<<"$run")" != SOLVED ]; then
    missing "exam schedule $exam_schedule of exam session $exam_session is $(jq -r '.status' <<<"$run"): $(jq -r '.error // "no reason given"' <<<"$run"); no exam schedule is published"
  fi
  log "exam schedule $exam_schedule solved: $(jq -r '.score // empty' <<<"$run"), $(jq -r '.unassigned // 0' <<<"$run") exam(s) without a place"
  remember exam_schedule "$exam_schedule"
fi
if [ "$(state exam_published)" != yes ]; then
  api POST "/api/exam-schedules/$exam_schedule/publish" >/dev/null \
    || missing "exam schedule $exam_schedule is solved but not published"
  remember exam_published yes
  log "exam schedule $exam_schedule published"
fi

# The first student of every course of Софтуерни и интернет технологии, taught in Bulgarian.
numbers="$(awk -F';' 'NR > 1 && $2 == "Софтуерни и интернет технологии" && $4 == "BULGARIAN" && !seen[$3]++ { print $1 }' \
  "$release_dir/data/synthetic/students.csv" | head -n 4 | paste -sd, -)"
sed -i '/^TIMETABLE_EXAMPLE_NUMBERS=/d' "$ENV_FILE"
echo "TIMETABLE_EXAMPLE_NUMBERS=$numbers" >> "$ENV_FILE"
version="$(cat "$STATE_FILE")"
compose_in "$OPT_DIR/current" "${version#v}" up -d --no-deps --wait client >/dev/null 2>&1 \
  || missing "the client did not restart with the note about the example"
remember "done" yes
log "the example is published at $base; faculty numbers to try: $numbers"
