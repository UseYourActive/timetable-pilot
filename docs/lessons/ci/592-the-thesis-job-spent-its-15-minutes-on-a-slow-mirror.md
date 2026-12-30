---
date: 2026-12-29
---
# The thesis job spent its 15 minutes on a slow Ubuntu mirror ([#592](https://github.com/UseYourActive/timetable-pilot/issues/592), run 52469629126)

`thesis` was cancelled at its limit and `ci-ok` was red after it. `apt-get update` fetched 7 MB in 99 s (70 kB/s), and of the 101 MB for LibreOffice the largest package never arrived, so no diagram, test case or page was checked. It ran from 07:05 to 07:20 UTC; the runs that started at 07:00 and 07:21 built the thesis in one minute.
The same mirror cancelled `ui-speed` ([#836](https://github.com/UseYourActive/timetable-pilot/issues/836), job 162456401883): `playwright install --with-deps` spent 14 minutes on 22 MB of fonts that no test needs. The browser jobs now install Chromium without `apt-get`, in a step with a limit of 5 minutes; `tools/github/workflows.test.mjs` keeps it so.
**Rule:** install in CI only packages that the image lacks and the job needs. When `thesis` or `tools` is cancelled, look at the last line of its log first. A `Get:` line of `apt-get` is the mirror of that runner, no finding about your change; a new commit runs it again, since agents cannot re-run jobs.
