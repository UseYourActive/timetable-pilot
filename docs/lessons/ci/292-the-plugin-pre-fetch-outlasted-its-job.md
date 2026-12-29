---
date: 2026-12-28
---
# The plugin pre-fetch outlasted its job and the shard was cancelled without a reason (2026-12-28, [#292](https://github.com/UseYourActive/timetable-pilot/issues/292))

On run 52058397999 (PR of #259) the `datasets-rest` shard met HTTP 429 for `maven-dependency-plugin:3.8.1` at about 04:52, 04:59 and 05:07 and was cancelled at 30 minutes, still in `tools/ci/maven-plugins.sh`: the script counted tries, not time, and each try spent about seven minutes in Maven's own retries. A cancelled job shows no cause and agents cannot re-run it.
**Rule:** a step that waits for an outside service has a time budget below its job's limit. The script now stops after `MAVEN_BUDGET` (1200 s) with "could not be resolved within 1200 s", and `tools/ci/ci.test.mjs` checks that every job that runs it has `timeout-minutes` of at least budget / 60 + 10.
On PR #280 (run 52251120648) the test of that budget failed once: the first try started in the same millisecond as the script, so the time left equalled the whole budget, the comparison `left < try` was false, and the try that the budget ended was taken for an ordinary timeout and tried again. A boundary compared with `<` instead of `<=` hides until the clock does not move; the script compares with `-le` now, and a test with a stopped `date` repeats the case every time.
