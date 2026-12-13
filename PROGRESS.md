# PROGRESS

## Summary (slice 1 — done)

**What works**
- **Import** (`POST /api/datasets`, UI tab "Импорт"): `data/ai-sit.json` gives 27 teachers, 49 perfokartas, 646 rows (605 full-time, 41 part-time), 232 course projects, 148 memberships → **251 weekly classes**. Union streams, lecture streams, composite group identity, week ranges, room spellings, "Зала на X" and memberships are handled. Data problems show up as warnings. Course projects are listed separately.
- **Generate** (UI tab "Генериране"): Timefold solves in the background. The UI shows progress, score and unplaced classes, can stop a run early, and explains every broken rule (hard first) with examples. Results are stored in Postgres.
- **Rules**: R1–R8 and R10–R13 as Timefold constraints, R2/R3/R4 in the import, each with named ConstraintVerifier or unit tests (`docs/specs/timetable/slice-1.md` maps each criterion to its test). The 8 constraints and tests of the old prototype were ported.
- **View** (UI tab "Разписи"): one sheet per year/semester/course/stream/specialty/group (+ language), in the official layout. Filter by teacher, specialty, course and group, plus free-text search.
- **HTML export** of the filtered sheets in the same layout (same server-side grid layout as the web view).
- **Quality gates** (`scripts/test.ps1`): Spotless, Error Prone + NullAway, ArchUnit BCE rules, 202 backend tests (unit, ConstraintVerifier, jqwik, @QuarkusTest incl. an end-to-end run on the sample), JaCoCo at 98% lines / 95% branches (gate 90%), 2 Testcontainers black-box tests against the container image, frontend type check + 14 Vitest tests + build. `test.ps1 -Mutation`: PIT 80% on control code (gate 80%).

**Solver result on the sample data**: after 60 s the best score is about -2hard. The same two hard violations remain after 5 minutes, so they look structural (see open questions): one R11 (Д. Динев's 3-hour lectures vs. his commitments) and one R7 (SIT 1к 1б has one lab and a shared stream lecture). R10 conflicts are gone after about 60 s. The UI explains both remaining violations.

**How to run** (Windows PowerShell 5.1 or PowerShell 7, Docker running, JDK 25 found automatically under `~/.jdks` or via `JAVA_HOME_25`):
```
./scripts/bootstrap.ps1        # checks tools, creates .env, installs frontend packages
./scripts/run.ps1              # backend :8095 (Dev Services Postgres) + frontend :5173; imports the sample and starts a 60 s run
# open http://localhost:5173  (Swagger UI: http://localhost:8095/q/swagger-ui)
./scripts/test.ps1             # all tests; -Fast for static checks + unit tests; -Mutation for PIT
./scripts/down.ps1             # stops backend, frontend and this service's Postgres container
```

**Left for slice 2**: R9 part-time planning between UI dates; R14 teacher notes → constraints through LangChain4j with an editable prompt (Settings page); LLM evals. Later slices: Keycloak, saved versions, the `-e2e`/`-perf` modules, deployment (`deploy-local.ps1`, Helm, Kargo), OpenTelemetry, security scans, `openapi-diff`, `docs.ps1`.

## Plan (slice 1)

| # | Step | Status |
| --- | --- | --- |
| 1 | `git init`, PROGRESS.md, .gitignore, AGENTS.md | done |
| 2 | Maven wrapper, parent POM (Java 25, Quarkus 3.40 LTS, Timefold BOM), modules `timetable-api`, `timetable-app`, `timetable-it` | done |
| 3 | Static checks: Spotless, Error Prone + NullAway, ArchUnit BCE rules, JaCoCo gate, PIT profile | done |
| 4 | `scripts/`: bootstrap, up, down, run, gen, test, db, doctor, smoke | done |
| 5 | OpenAPI contract → generated JAX-RS interfaces and DTOs | done |
| 6 | Flyway schema + room catalog seed; jOOQ classes generated from the migrations | done |
| 7 | `datasets` component: perfokarta JSON → weekly classes | done |
| 8 | `planning` component: time grid, planning entities, ported constraints + ConstraintVerifier tests | done |
| 9 | New constraints R1–R13, each with its own tests | done |
| 10 | Solver service: async solve, progress, score, explanation; persisted result | done |
| 11 | `export` component: sheets in the official layout, HTML export | done |
| 12 | REST boundaries + `@QuarkusTest` component tests; end-to-end generation test | done |
| 13 | `timetable-it`: black-box test against the container image + Postgres | done |
| 14 | Frontend: Vite + React + TS + MUI, generated client; import, generate, view, filters, export | done |
| 15 | Docs (spec with test mapping, ADRs, architecture), gates green, summary | done |

## Decisions

- **Spec change (2026-12-13, product owner):** the application only runs locally. No AWS, cloud, Kubernetes or deployment pipeline; slice 4 (deployment) is dropped.

- Timefold **1.35.0** instead of 2.x: 2.x makes score analysis (needed to explain hard violations) a commercial feature ([ADR 0001](docs/decisions/0001-timefold-1x-for-open-score-analysis.md)).
- Room catalog seeded by Flyway ([ADR 0002](docs/decisions/0002-seeded-room-catalog.md)); import kept as JSONB, solutions stored as assignments ([ADR 0003](docs/decisions/0003-store-assignments-not-solutions.md)).
- Frontend: TypeScript 5.9 (openapi-typescript peer range), MUI 9, openapi-fetch ([ADR 0004](docs/decisions/0004-frontend-stack.md)).
- Backend port **8095** (8080/8090 taken locally); container listens on 8080; Dev Services DB named `timetable` ([ADR 0005](docs/decisions/0005-local-ports-and-dev-services.md)).
- jOOQ code generated with `DDLDatabase` from the Flyway scripts (no database at build time).
- Constraint levels/weights are configurable (`timetable.constraints.<id>.level|weight`) through Timefold constraint weight overrides. Student gaps weigh 2, teacher gaps 1.
- Quarkus REST ignores `@ResponseStatus` on methods implementing generated interfaces, so a `@SuccessStatus` annotation + response filter sets 201/202.
- Scripts run on Windows PowerShell 5.1 as well (pwsh 7 is not installed on the pilot machine).

## Assumptions

- **One row (or union stream) = one weekly class.** The export has no weekly hours. A subgroup listed twice in the same lecture stream gets a second weekly lecture.
- **Lecture streams**: rows of one perfokarta with `unionNumber = 0`, the same discipline, specialty, course and weeks form one lecture. Lab and seminar rows are one class each. Union key = perfokarta + `unionNumber` + activity.
- **Groups**: "1а" = group 1, subgroup а. A label without a letter means subgroups а and б. Identity = specialty + course + **teaching language** + group + subgroup (English-taught cohorts are different students). One sheet per specialty/course/language/group.
- **Class length**: R2/R3 at class level; a union over several courses uses the highest course. Classes start at period starts (7:15, 9:15, 11:15, 13:30, 15:15, 17:15); a 3-hour class runs into the next period's first hour; period 7 (19:15–20:00) only holds the tail of a 3-hour class.
- **Maritime (R3/R4)**: specialty names match the configured list by exact name or name prefix ("Корабостроене и морска техника" ⇐ "Корабостроене"). Their week ranges are cut to weeks 1–10 at import (with a warning), and the `term-weeks` constraint guards it.
- **R6 and R7** count per week, so odd/even and half-term classes are handled. **R7 applies only to subgroups with at least one non-lecture class in the data.** Many subgroups (Агрономство, Корабоводене, …) only get lectures from this department; their exercises belong to departments outside the export.
- **R8 sport**: optional `sportClasses` array in the import document (specialty, course, group, language, weeks, teacherName); planned in a shared sports hall. Empty by default.
- **R10**: classes conflict only when days, hours and weeks overlap. "Odd/even" comes from week sets (e.g. "1-15 нечетни"). The sample has no parity data, only ranges such as 1-7/8-15, labelled "седм. 1-7".
- **R11**: weekly memberships (weekday + time) block the overlapping academic hours. Memberships tied to specific dates or without a weekday are one-offs: they are reported as warnings and do not block the weekly plan. Notes (`zabelejka`) are slice 2 (R14).
- **R12**: named rooms are alternatives (any one of them); "Зала на X" = any computer lab of department X; with no room named, lectures need a lecture hall, seminars a seminar room and labs a computer lab. `multimediaPC = да` → projector + PC in the room; `multimediaLaptop = да` → projector. 15 students per subgroup (config). Room types, capacities, equipment and departments in `V2__room_catalog.sql` are guesses (e.g. 608 Е 200 seats, labs 30; 611 Е and 229 НУК belong to КНТ).
- **Stream (поток)** is not in the export; sheets show "—".
- Gaps (R13) are counted in idle academic hours; lunch is not a gap.

## Open questions

### Answered by you (2026-12-13)

- **ССП = sport (спорт / спортна подготовка).** Basketball, fitness, table tennis, football and so on; the teachers rotate, so the timetable names none. → Sport classes need no teacher (and no teacher conflicts).
- **Course 4 (last year):** 2-hour classes are normal, and the last year has **10 teaching weeks** instead of 15. → Not yet changed in the code; see question 1 below.
- **Sport is always the last class of the day:** R8 stays a hard rule. (The official course I sheet with sport in the morning is the exception, not the rule.)
- **Only courses 1 and 2 have sport.** → The sport input should only accept courses 1 and 2.
- **Start times:** classes start only at the start of a pair (7:15, 9:15, 11:15, 13:30, 15:15, 17:15), as implemented.

### Questions for you (plain version)

_More official timetables are at http://umo.tu-varna.bg/index.php?option=com_razp_zimen_sem&Itemid=30; reading them to answer these is in progress._

1. **Course 4: 2 or 3 hours, and which weeks?** The spec says a course 4 class lasts 3 academic hours (2 h 15 min); your sheets show 2 (1 h 30 min). Should the planner use 2 hours for course 4? In the data, course 4 rows say weeks "1-15" (76 rows), not 1-10. Should I treat every course 4 class as weeks 1–10, whatever the row says? And is that only СИТ, or every bachelor programme?
2. **Sport details:** how many hours a week does a course 1 or 2 group have sport (one 2-hour class?), and do all groups of one course have sport at the same time? The export has no sport, so for now I'd add a simple list to fill in by hand.
3. **Every other week ("нечетна седмица") and optional subjects:** your sheets show some classes only on odd or even weeks, and optional subjects ("фак. дисциплина", like УСП). The export file never says "odd week" or "optional". Is that information anywhere in the source system, or does the scheduler decide it by hand?
4. **Rooms:** the export only has room names, so I guessed each room's seats, type (lecture hall, lab, seminar room) and whether it has a projector or PC. Is there a list of rooms with that information? Which rooms are "Зала на КНТ" (the department's own labs)? Are "114 М" (on your sheet) and "114 МФ" (in the data) the same room? And about how many students are in one subgroup (I assumed 15)?
5. **Commitments with dates:** teachers' commitments (councils, committees) normally say a weekday, like "every Tuesday 13:00–15:00", and those block the teacher every week. A few have specific dates instead (e.g. 9–11 September) or no weekday. Should those block anything in the weekly timetable, or be ignored?
6. **Two problems the planner can't solve with this data:** (a) Д. Динев is busy Monday and Tuesday 13:00–15:00 and all Friday 9:00–17:00, and has too many classes for the time left (this may fix itself with question 1). (b) Group 1б of СИТ course 1 has only one lab in the data, and rule R7 needs it on the same day as the shared WEB дизайн lecture. Is the data right, or should R7 ("no day with only lectures") be a preference instead of a must?
7. **A note that contradicts a commitment (for slice 2):** Е. Мехмед has a commitment that blocks Monday–Wednesday 17:15–18:45, but its note says "please plan my classes 17:15–19:00 Monday to Wednesday". Should the note win (it's a wish for classes then) or the blocked time?

### Answered by the reference timetables (`docs/reference/`)

- **Stream (поток):** VI for СИТ in every course, so it's a fixed code per specialty. To do: a config map specialty → stream instead of "—".
- **One row = one weekly class:** the course I and II sheets show one lecture and one lab per subgroup per discipline each week, matching the rows.
- **Part-time layout (slice 2):** dated rows (one per calendar day), holidays shaded grey (07.09.2026), 3-hour blocks 8:15–11:00 and 14:15–17:00, break 13:15–14:00.

### To do (no answer needed)

- Teacher change mid-term: rows of one discipline with weeks 1-8 and 9-15 share one slot on the official sheet (course II, "л. ОК"). The solver allows it but doesn't prefer it; add a soft constraint.
- Add the room names seen on the sheets to the catalog (list in `docs/reference/README.md`).
- Clean up the Error Prone warnings (StringSplitter, LoopOverCharArray and a few more).
