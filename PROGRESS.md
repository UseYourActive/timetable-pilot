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

### Questions for you

1. **Class length for course 4 (R2):** the official course IV sheet (`docs/reference/example-full-time-sit-course-4.png`) has only 2-hour classes, but R2 says course 4 takes 3 academic hours. The code follows R2 for now, and that's part of why Д. Динев's lectures don't fit. Which is right for 2026/2027?
2. **What is "ССП"?** A whole-group class with no teacher or room ("ССП 1 ч." in course I, "ССП - 3ч." in course II). Is it sport? If so, the official sheets have classes after it, which breaks R8 (sport is always the last class). And where will sport data come from (blueprint §16)?
3. **Odd/even weeks and electives:** the official sheets mark odd/even weeks ("нечетна седмица"), optional subjects ("фак. дисциплина") and elective lectures for part of a group, but the export has no field for any of them. Is there one in the source system?
4. **Classes off the period grid:** course I has a 3-hour seminar 15:15–18:00, and part-time labs start at 8:45 or end at 19:30. Should full-time classes be allowed to start at any academic hour, or only at period starts (current rule)?
5. **Room list:** is there a real list with capacities, equipment (projector, PC) and departments? Which rooms are "Зала на КНТ"? Is "114 М" on the sheets the same room as "114 МФ" in the data? Real group sizes would also help (the code assumes 15 per subgroup).
6. **Dated commitments:** memberships tied to dates (e.g. 2026-09-09…11) or without a weekday don't block the weekly plan at the moment. Should they?
7. **The two hard violations left on the sample:** Д. Динев is blocked Mon/Tue 13:00–15:00 and all Friday 9:00–17:00 but teaches many 3-hour course-4 classes (see question 1). SIT course 1 subgroup 1б's single lab must share a day with the WEB дизайн stream lecture (R7). Confirm the data or relax a rule (rule levels are configurable).
8. **Notes vs. commitments (slice 2):** Е. Мехмед's note asks for classes 17:15–19:00 Mon–Wed, but the same membership blocks exactly those hours. Which wins?

### Answered by the reference timetables (`docs/reference/`)

- **Stream (поток):** VI for СИТ in every course, so it's a fixed code per specialty. To do: a config map specialty → stream instead of "—".
- **One row = one weekly class:** the course I and II sheets show one lecture and one lab per subgroup per discipline each week, matching the rows.
- **Part-time layout (slice 2):** dated rows (one per calendar day), holidays shaded grey (07.09.2026), 3-hour blocks 8:15–11:00 and 14:15–17:00, break 13:15–14:00.

### To do (no answer needed)

- Teacher change mid-term: rows of one discipline with weeks 1-8 and 9-15 share one slot on the official sheet (course II, "л. ОК"). The solver allows it but doesn't prefer it; add a soft constraint.
- Add the room names seen on the sheets to the catalog (list in `docs/reference/README.md`).
- Clean up the Error Prone warnings (StringSplitter, LoopOverCharArray and a few more).
