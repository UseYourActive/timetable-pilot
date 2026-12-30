---
status: accepted
date: 2026-12-25
characteristic: Performance efficiency
---

# Timetable view speed

| Part | Scenario |
| --- | --- |
| Source | Staff member |
| Stimulus | Opens the whole university's timetables |
| Artifact | Web client |
| Environment | 182 sheets, desktop browser |
| Response | The first sheets are visible and the page responds |
| Measure | First 10 sheets within 2 s after the data arrives |

## Status

Rendering all 182 sheets took about 1 s in tests (2026-12-13).

Checked on every pull request that can change the client (#961), and on `main`, by the CI job `ui-speed` (#50):
`frontend/e2e/q005-speed.spec.ts` opens the
built client in Chromium with a fixed answer of 182 sheets (`frontend/e2e/fixtures/sheets.ts`, 60 classes
each, 10 920 in all; no server, no solver) and measures from the end of the `/sheets` response to the first
animation frame in which the tenth sheet has a size. After one warm-up it measures 10 page loads; the build
fails when their median is above 2000 ms. The median, the fastest and the slowest run go into the job summary.

A second test of the same file measures the public search in week mode (#483) in the same way and with the same
limit; its median is in the log and in the test report.

Why the limit is Q005 itself: ten runs on a development machine (2026-12-27) took 128-146 ms, median 134 ms,
so even a CI runner several times slower stays far below 2 s, and the median of ten loads cannot be pushed
over it by one slow run. A page made slow on purpose fails it: `Q005_SLOW_MS=200 npm run e2e:client` (each sheet
holds the main thread 200 ms) gave a median of 2134 ms, and a 250 ms busy loop in `SheetView` 2637 ms.
Run it locally with `npm run e2e:client` in `frontend` (on a system Playwright has no browser for, add
`PLAYWRIGHT_CHROMIUM=/usr/bin/chromium`).

`frontend/src/components/LessonEditor.test.tsx` renders ten editable sheets with a class in every hour (650 classes) and holds one of them; both must stay under 2 s (#31).
