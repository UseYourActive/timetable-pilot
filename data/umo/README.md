# Official timetables, saved locally

Everything here comes from umo.tu-varna.bg (bachelor, winter semester 2026/2027, downloaded
2026-12-13). The summer semester is not published yet; master's timetables live on each
department's own site and are not included. How to refresh: `tools/umo/README.md`.

| File | What |
| --- | --- |
| `zimen-html.tar.gz` | All 298 timetable pages as published (67 specialties, full-time, English-taught and part-time) |
| `zimen/index.json` | Which page is which: specialty code and id, course, group |
| `zimen/cells.json` | Every page parsed into classes: day, subgroup, start hour, length, text, grey (even weeks) |
| `zimen-export.json` | The whole university's full-time timetable turned back into a perfokarta export (the format of `data/ai-sit.json`), importable in the app |

## zimen-export.json

Built by `tools/umo/build_export.py`. Realistic input for the solver: ~470 teachers, ~4,000 rows,
~2,400 weekly classes, 98 sport groups, and every room on the sheets (Flyway `V3`).

- **Teachers:** the people named on the sheets (167, as "Р. Радков"). They teach the labs and
  seminars too: a class without a name goes to the named teacher of the same subject (same
  specialty and course first), while that teacher stays within 36 academic hours a week. Subjects with
  nobody named, or whose teachers are full, get a placeholder ("Преподавател ООП (СИТ)").
- **Shared classes:** classes with the same subject, room, time and weeks on several sheets are
  one union stream (lecture streams, Bulgarian for foreign students, …).
- **Weeks:** "(нечетна/четна седмица)" and ranges such as "(1-7с.)" are kept in `weeks`.
- **Rooms are not pinned:** the planner may put a class in any free room of the right kind (hall,
  seminar room, lab) and size. `--pin-rooms` builds a version that keeps the printed rooms.
- **Kept for comparison:** each row carries `_official` (day, start hour, hours and room on the
  real sheet); the importer ignores it. The manual run `OfficialScoreRun` (test sources,
  `planning/control`, #89) reads it to score the official timetable with our rules; results in
  `docs/quality/Q001-solver-quality.md` under "vs official".
- **Not known:** multimedia needs, departments, teachers' commitments; all left empty.

Import it with `./scripts/run.ps1 -Dataset data/umo/zimen-export.json -TimeLimitSeconds 600`: the recommended time
for the whole university in `docs/quality/Q001-solver-quality.md`.

## exams/

The official winter exam schedules 2026/2027, downloaded on 2026-12-25 (`node tools/umo/exams.mjs fetch`).

| File | What |
| --- | --- |
| `html.tar.gz` | The pages as published: regular and resit sessions, full-time and part-time, and the mid-term tests |
| `exams.json` | Parsed exams (`node tools/umo/exams.mjs parse`): `regular` (537 rows), `partTime` (536, each with regular and resit), `resit` (222, one per teacher) |

What they show: `docs/reference/exam-findings.md`.
