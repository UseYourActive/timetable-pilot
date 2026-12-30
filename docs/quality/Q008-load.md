---
status: accepted
date: 2026-12-28
characteristic: Performance efficiency (capacity)
---

# Many visitors at the same time

| Part | Scenario |
| --- | --- |
| Source | Students on the first day of a semester, one planner, staff logging in |
| Stimulus | Readers grow in four steps up to 200 at once (`USERS`), each searching, reading a timetable or fetching a calendar file every 1-3 s, while one planner plans the sample again and two staff members log in |
| Artifact | The containers of `compose.yaml` (client proxy, server, export, auth, Keycloak, PostgreSQL) with the sample `data/ai-sit.json` |
| Environment | One machine; the size is written into every report, because runners differ |
| Response | Every scenario answers; the monitoring shows which resource gives way first |
| Measure | Per scenario: 95th percentile of the answer time at most 2 s (as Q005; planning requests 5 s), errors below 1 %. A resource counts as used up at 80 % of its limit |

## How it is measured

One command against the local containers, after `docker compose --profile monitoring up -d --build --wait`:

```
node tools/load/load.mjs [--profile ramp|smoke] [--users 200] [--step 1m] [--out .run/load]
```

It logs in as the development user `staff.dev`, makes sure a published timetable with calendar files exists
(imports, plans and publishes the sample once otherwise), runs the k6 scenarios of `tools/load/scenarios.js`
(the local `k6`, or the pinned image `grafana/k6`) and writes `report.md`:

- the machine (cores, processor, memory, system) and the run;
- for each scenario (`search`, `read`, `calendar`, `login`, `planning`) the requests per second, the median and
  the 95th percentile of the answer time and the share of errors, from the k6 summary;
- the highest share of its limit that each resource reached during the run, from Prometheus: CPU of the process,
  heap, busy worker threads and time in garbage collection of server, auth and export, and the CPU of the machine;
- the first bottleneck: the resource with the largest share, with its number and its query.

k6 exits with 99 when a scenario crossed the limits above; the report is written anyway.

The public lookup of a student's own timetable (`getStudentTimetable`) is not a scenario: it is limited per client
address (`429`, `docs/architecture/access.md`), and every k6 user comes from the same address, so the test would
measure the limit, not the server.

**The failed-login limit stays on.** The login scenario uses the right password, so it does not count against the
limit; nothing in the test sets `TIMETABLE_AUTH_LIMIT_*`, `tools/load/load.test.mjs` fails when one of its files
does, and the report reads the environment of the auth container and says that the limit runs as configured.

## Where it runs

`.github/workflows/load.yml`: by hand (with `users` and `step`) and every Monday, with the report in the job
summary and the artifact `load-test`. On a pull request that changes `tools/load/` or the contract, one user runs
every scenario once (`--profile smoke`), and any error fails the job, so the scenarios keep fitting the API. It is
no gate for every pull request: runners differ too much in speed.

## Results

[2026-12-28](load/2026-12-28.md), 4 cores and 16 GB, up to 400 readers: no request failed, but the 95th percentile of
search (4.1 s at 39 requests/s) and reading (4.1 s at 21 requests/s) crossed the 2 s. The first bottleneck was the CPU
of the machine at 99.6 % (`system_cpu_usage`, k6 included), with the server process at 69.4 % and its heap at 83.7 %.
Calendar files (stored in advance) stayed at 1.9 s, login at 0.1 s.

[2026-12-28, after #423](load/2026-12-28-after-423.md), 4 cores and 15.3 GB (Intel Xeon 6975P-C), up to 400 readers
(`--users 400`), after the sheets of an ended run are built once and kept in memory: **search and read now meet the
2 s.** The 95th percentile of search was 87 ms (before 4123 ms) at 101.6 requests/s, of reading 98 ms (before
4051 ms) at 39.3 requests/s, with no error; calendar files 99 ms, login 120 ms, planning 81 ms. Measured capacity:
400 readers at about 155 requests/s of search, reading and calendar files together, 95th percentile below 0.1 s.
`timetable_sheets_built_total` ended at 25 for the 25 runs whose sheets were read (one build each). The machine's CPU
was still the busiest resource at 95.3 % (k6 included), with the server process at 34.4 % (before 69.4 %) and its heap
at 9.9 % (before 83.7 %); since no scenario crossed a limit, there is no next bottleneck to follow up.

2026-12-29, the list of timetables with many stored runs (#538), 4 cores and 15 GB, the server and database of
`node tools/workspace/setup.mjs`. **250 stored runs** with 2437 placements each; 20 simultaneous
`GET /api/timetables` without a login, repeated for up to 25 rounds:

| Reading of the runs | JSON per run | One call, median | 20 at once, median | 20 at once, 95th percentile |
| --- | --- | --- | --- | --- |
| before: every row with its `solution` | 270 kB | 517 ms | 4636 ms | 4945 ms (140 calls) |
| before: every row with its `solution` | 314 kB | not measured | HTTP 500, `Java heap space` | HTTP 500 |
| after: only the columns of a run | 314 kB | 6 ms | 25 ms | **60 ms** (500 calls, slowest 85 ms) |

With a staff login, whose answer holds all 250 runs, the 95th percentile after the change was 53 ms. The time no
longer depends on the size of the stored solutions, because lists and lookups of runs do not select them.
