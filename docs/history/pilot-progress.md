# PROGRESS

> Record of the pilot, finished before tickets existed. Its **Assumptions** and answered questions still apply; open work is in GitHub issues, and Java is now 21.

## Summary (slice 1 — done)

**What works**
- **Import** (`POST /api/datasets`, UI tab "Импорт"): `data/ai-sit.json` gives 27 teachers, 49 perfokartas, 646 rows (605 full-time, 41 part-time), 232 course projects, 148 memberships → **251 weekly classes**. Union streams, lecture streams, composite group identity, week ranges, room spellings, "Зала на X" and memberships are handled. Data problems show up as warnings. Course projects are listed separately.
- **Generate** (UI tab "Генериране"): Timefold solves in the background. The UI shows progress, score and unplaced classes, can stop a run early, and explains every broken rule (hard first) with examples. Results are stored in Postgres.
- **Rules**: R1–R8 and R10–R13 as Timefold constraints, R2/R3/R4 in the import, each with named ConstraintVerifier or unit tests (`docs/specs/timetable/slice-1.md` maps each criterion to its test). The 8 constraints and tests of the old prototype were ported.
- **View** (UI tab "Разписи"): one sheet per year/semester/course/stream/specialty/group (+ language), in the official layout. Filter by teacher, specialty, course and group, plus free-text search.
- **HTML export** of the filtered sheets in the same layout (same server-side grid layout as the web view).
- **Quality gates** (`scripts/test.ps1`): Spotless, Error Prone + NullAway, ArchUnit BCE rules, 202 backend tests (unit, ConstraintVerifier, jqwik, @QuarkusTest incl. an end-to-end run on the sample), JaCoCo at 98% lines / 95% branches (gate 90%), 2 Testcontainers black-box tests against the container image, frontend type check + 14 Vitest tests + build. `test.ps1 -Mutation`: PIT 80% on control code (gate 80%).

**Solver result on the sample data** (after the R2 and final-year changes): **0 hard / about -110 soft after 60 s**, so every rule R1–R13 holds. The soft score is gaps for teachers and subgroups.

**How to run** (Windows PowerShell 5.1 or PowerShell 7, Docker running, JDK 25 found automatically under `~/.jdks` or via `JAVA_HOME_25`):
```
./scripts/bootstrap.ps1        # checks tools, creates .env, installs frontend packages
./scripts/run.ps1              # backend :8095 (Dev Services Postgres) + frontend :5173; imports the sample and starts a 60 s run
# open http://localhost:5173  (Swagger UI: http://localhost:8095/q/swagger-ui)
./scripts/test.ps1             # all tests; -Fast for static checks + unit tests; -Mutation for PIT
./scripts/down.ps1             # stops backend, frontend and this service's Postgres container
```

**Left for slice 2**: R9 part-time planning between UI dates; R14 teacher notes → constraints through LangChain4j with an editable prompt (Settings page); LLM evals. Later slices: Keycloak, saved versions, the `-e2e`/`-perf` modules, security scans, `openapi-diff`, `docs.ps1`. No deployment: the app runs locally only.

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

- Timefold **1.35.0** instead of 2.x: 2.x makes score analysis (needed to explain hard violations) a commercial feature ([ADR 0001](../decisions/0001-timefold-1x-for-open-score-analysis.md)).
- Room catalog seeded by Flyway ([ADR 0002](../decisions/0002-seeded-room-catalog.md)); import kept as JSONB, solutions stored as assignments ([ADR 0003](../decisions/0003-store-assignments-not-solutions.md)).
- Frontend: TypeScript 5.9 (openapi-typescript peer range), MUI 9, openapi-fetch ([ADR 0004](../decisions/0004-frontend-stack.md)).
- Backend port **8095** (8080/8090 taken locally); container listens on 8080; Dev Services DB named `timetable` ([ADR 0005](../decisions/0005-local-ports-and-dev-services.md)).
- jOOQ code generated with `DDLDatabase` from the Flyway scripts (no database at build time).
- Constraint levels/weights are configurable (`timetable.constraints.<id>.level|weight`) through Timefold constraint weight overrides. Student gaps weigh 2, teacher gaps 1.
- Quarkus REST ignores `@ResponseStatus` on methods implementing generated interfaces, so a `@SuccessStatus` annotation + response filter sets 201/202.
- Scripts run on Windows PowerShell 5.1 as well (pwsh 7 is not installed on the pilot machine).

## Assumptions

- **One row (or union stream) = one weekly class.** The export has no weekly hours. A subgroup listed twice in the same lecture stream gets a second weekly lecture.
- **Lecture streams**: rows of one perfokarta with `unionNumber = 0`, the same discipline, specialty, course and weeks form one lecture. Lab and seminar rows are one class each. Union key = perfokarta + `unionNumber` + activity.
- **Groups**: "1а" = group 1, subgroup а. A label without a letter means subgroups а and б. Identity = specialty + course + **teaching language** + group + subgroup (English-taught cohorts are different students). One sheet per specialty/course/language/group.
- **Class length**: 2 academic hours (R2, changed), 3 for maritime courses 3–4 (R3); a union over several courses uses the highest course. 2-hour classes start at period starts (7:15, 9:15, 11:15, 13:30, 15:15, 17:15); 3-hour classes also at 8:15 and 14:15.
- **Maritime (R3/R4)**: specialty names match the configured list by exact name or name prefix ("Корабостроене и морска техника" ⇐ "Корабостроене"). Their week ranges are cut to weeks 1–10 at import (with a warning), and the `term-weeks` constraint guards it.
- **R6 and R7** count per week, so odd/even and half-term classes are handled. **R7 is soft (weight 20) and applies only to subgroups with at least one non-lecture class in the data.** Many subgroups (Агрономство, Корабоводене, …) only get lectures from this department; their exercises belong to departments outside the export.
- **R8 sport**: optional `sportClasses` array in the import document (specialty, course, group, language, weeks, teacherName); planned in a shared sports hall. Empty by default.
- **R10**: classes conflict only when days, hours and weeks overlap. "Odd/even" comes from week sets (e.g. "1-15 нечетни"). The sample has no parity data, only ranges such as 1-7/8-15, labelled "седм. 1-7".
- **R11**: weekly memberships (weekday + time) block the overlapping academic hours. Memberships with dates are one-off absences: they do not block the weekly plan; their classes are listed as needing a substitute. Part-time classes have dates themselves and are planned around them (#531). Memberships with neither a weekday nor dates are reported as warnings. Notes (`zabelejka`) are slice 2 (R14).
- **R12**: named rooms are alternatives (any one of them); "Зала на X" = any computer lab of department X; with no room named, lectures need a lecture hall, seminars a seminar room and labs a computer lab. `multimediaPC = да` → projector + PC in the room; `multimediaLaptop = да` → projector. 15 students per subgroup (config). Room types, capacities, equipment and departments in `V2__room_catalog.sql` are guesses (e.g. 608 Е 200 seats, labs 30; 611 Е and 229 НУК belong to КНТ).
- **Stream (поток)** and the specialty code come from `specialties.csv` (generated from the official sheets; codes for Е/ЕЕ/ЕСЕО/ЕТЕТ guessed by name).
- Gaps (R13) are counted in idle academic hours; lunch is not a gap.

## Open questions

### Answered by you (2026-12-13)

- **ССП = sport (спорт / спортна подготовка).** Basketball, fitness, table tennis, football and so on; the teachers rotate, so the timetable names none. → Sport classes need no teacher (and no teacher conflicts).
- **Course 4 (last year):** 2-hour classes are normal, and the last year has **10 teaching weeks** instead of 15. → Not yet changed in the code; see question 1 below.
- **Sport is always the last class of the day:** R8 stays a hard rule. (The official course I sheet with sport in the morning is the exception, not the rule.)
- **Only courses 1 and 2 have sport.** → The sport input should only accept courses 1 and 2.
- **Start times:** classes start only at the start of a pair (7:15, 9:15, 11:15, 13:30, 15:15, 17:15), as implemented.

### Answered by the official timetables on umo.tu-varna.bg (2026-12-13)

All 298 published timetables were downloaded and analysed (`tools/umo/`, details in
`docs/reference/umo-findings.md`):

- **Class length:** 93% of course 4 classes are 2 hours in every programme except Корабоводене (КВ), where all course 4 classes are 3 hours. R2 as written does not match practice; R3 does.
- **Sport:** courses 1 and 2 only, one 2-hour class a week, all groups of a specialty and course at the same time. (The official sheets often have classes after sport; we keep R8 anyway, as decided.)
- **Odd/even weeks** are common on the sheets ("(нечетна седмица)", grey cells), and so are week ranges ("(1-7с.)", "(1-10 седм.)"). Optional subjects say "фак. дисциплина".
- **Rooms:** "114 М" is the real name ("114 МФ" in the data is the same room). About 220 room names are known now.
- **Stream (поток):** a number per specialty, shared by specialties with common lectures (СИТ and КС = VI; English-taught = VIII).

### Answered by you, round 2 (2026-12-13) — implemented

- **R2 changed:** every class is 2 academic hours; only maritime specialties in courses 3–4 take 3 (R3).
- **Course 4 = 10 weeks** in every programme (`timetable.import.final-year-course=4`, `final-year-last-week=10`); weeks after 10 are cut at import, with one summary warning.
- **3-hour classes may start at 8:15 and 14:15** as well (new hard rule `class-start`, R1; each class only gets the start times allowed for its length).
- **Every other week is configurable per discipline:** `biweekly-disciplines.csv` (specialty; course; discipline; type). A class of subgroup б runs in even weeks, any other in odd weeks, so pairs share a slot. The default list (15 rules) comes from matching the official sheets' "(нечетна/четна седмица)" cells to this export (`tools/umo/biweekly.py`).
- **Group = 30, subgroup = 15** students (already the assumption).
- **R7 is a new university rule:** it stays hard. With the corrected rules the sample now solves to **0 hard** in 60 s, R7 included.
- New `specialties.csv`: sheet codes and streams per specialty (СИТ = VI, English-taught = VIII).

### Answered by you, round 3 (2026-12-13) — implemented

- **Dated absences need a substitute.** A one-off commitment on calendar dates (e.g. 9–11 September) no longer blocks anything in the weekly timetable. The classes of that teacher on those dates at overlapping hours (weekly classes by weekday and teaching week, part-time classes by their own date, also before the term) are listed as "нужен заместник" (`GET /api/timetables/{id}/substitutions`, table "Замествания" on the Generate tab). Dates outside the term without a part-time class are listed as such. The term start is `timetable.term.start-date` (assumed **Monday 2026-09-14**, please confirm).
- **All official timetables saved locally** (`data/umo/`, see its README): the 298 pages, parsed classes, and a university-wide perfokarta export with generated teachers, `data/umo/zimen-export.json`. Every room on the sheets is now in the catalog (Flyway V3, 185 rooms, plus a sports hall; "114 МФ" renamed to "114 М").

### Answered by you, round 4 (2026-12-13)

- **Е. Мехмед:** old data from a previous planner — no change needed.
- **First teaching day varies:** now a setting in the UI (tab "Настройки", `GET/PUT /api/settings`, stored in Postgres; default `timetable.term.start-date=2026-09-14`). Week 1 is the Monday-to-Sunday week that holds that day; dates before it are outside the term.
- **Rooms:** the list extracted from the official timetables is the real list. Teachers are not tied to rooms (the planner picks a room per class).

### Answered by you, round 5 (2026-12-13)

- **The teachers are the names on the sheets.** The university-wide data now uses them for labs and seminars too (same subject, same specialty and course first, at most 20 weekly classes each); placeholders only where nobody is named or the named teachers are full. 466 teachers (167 named) instead of 931.

### Answered by you, round 6 (2026-12-13) — implemented

- **Rooms are free:** in the university-wide data, classes are no longer pinned to the room printed on the sheet; the planner picks any free room of the right kind and size (`tools/umo/build_export.py --pin-rooms` keeps them). With free rooms the first placement became much slower (every timeslot × room pair per class; on 2,440 classes it did not finish in 10 minutes). Now `solverConfig.xml` places the timeslot first and then the room, and the time-based rules (conflicts, R1, R5–R8, R11, gaps) count a class as soon as it has a time, so the time step sees conflicts. Whole university, everything placed: **-380hard after 3 minutes**, still improving with more time (give it 10+ minutes). The sample still solves to 0 hard in 60 s.
- **Empty page fixed:** the timetable view rendered every sheet at once (182 sheets, ~18,600 cells, each a styled component with a tooltip), which froze the browser. It now uses plain table cells with one stylesheet (all 182 render in about 1 s in tests), shows 10 sheets at a time with "Покажи още", and refreshes on its own while waiting for data or a running solver.

### Answered by you, round 8 (2026-12-13)

- **Goal: 0 hard.** Clashes (R10) stay a must. **Sport last (R8) is now soft** (weight 20 per class after sport).
- **Hard:** R1, R3, R5, R6, R10, R11, R12. **Soft:** R7 (20 per day), R8 (20 per class), R13 gaps (2 per idle group hour, 1 per idle teacher hour).

- **Fixed (my mistakes):** 3-hour classes applied to every maritime specialty instead of Корабоводене only (now `timetable.import.long-class-specialties`); the converter capped borrowed classes per teacher by count, not hours (now 36 hours). Whole university after 5 minutes: **-51hard** = 30 R6 (groups whose official load exceeds 30 h/week) + 21 clashes that keep falling with time.

### Questions for you (plain version)

1. **R6 cannot be met for some groups, not even by the official timetables.** With 5 days × 6 hours a group can have at most 30 hours a week. The official sheets give ИИ course 1 38 hours a week (busiest day 10 hours), ЕОК course 1 44 hours (10 hours), Корабоводене course 4 33 hours (9 hours). `WeeklyLoadCheck` listed 16 such subgroups; since #90 every import lists them as `R6:` data notes on the Import page (12 subgroups in `data/umo/zimen-export.json` on 2026-12-26, no `R12` class without a fitting room). To reach 0 hard: raise the limit for those programmes, make R6 a preference, or trim their hours? **Since #21 (2026-12-26):** the limit is raised per specialty and course in `timetable.daily-hours.limits` to the lowest value that makes the busiest week possible (7 hours for all five programmes); the default stays 6.

### Answered by you, round 7 (2026-12-13) — implemented

- **R7 is not a must:** "no lectures-only day" is now a soft rule with weight 20 (one such day costs as much as 20 idle hours), so it never makes a timetable count as failing. Whole university after 3 minutes: **-84hard** (was -380), all classes placed; the rest are teacher/room/group clashes and a few days over 6 hours, still falling with more time.
- Fixed two converter bugs found on the way: "(нечетна седмица - 1-9 с.)" (parity and weeks in one bracket) and lectures of subjects starting with "У" being read as labs ("л. УЕЕС").

### Questions for you (plain version)

None open right now.

### Answered by the reference timetables (`docs/reference/`)

- **Stream (поток):** VI for СИТ in every course, so it's a fixed code per specialty. To do: a config map specialty → stream instead of "—".
- **One row = one weekly class:** the course I and II sheets show one lecture and one lab per subgroup per discipline each week, matching the rows.
- **Part-time layout (slice 2):** dated rows (one per calendar day), holidays shaded grey (07.09.2026), 3-hour blocks 8:15–11:00 and 14:15–17:00, break 13:15–14:00.

### To do (no answer needed)

- Teacher change mid-term: rows of one discipline with weeks 1-8 and 9-15 share one slot on the official sheet (course II, "л. ОК"). The solver allows it but doesn't prefer it; add a soft constraint.
- Add the room names seen on the sheets to the catalog (list in `docs/reference/README.md`).
- Clean up the Error Prone warnings (StringSplitter, LoopOverCharArray and a few more).
