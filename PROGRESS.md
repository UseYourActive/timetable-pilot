# PROGRESS

## Summary

_Written when slice 1 is done._

## Plan (slice 1)

| # | Step | Status |
| --- | --- | --- |
| 1 | `git init`, PROGRESS.md, .gitignore, AGENTS.md | done |
| 2 | Maven wrapper, parent POM (Java 25, Quarkus 3.40 LTS, Timefold BOM), modules `timetable-api`, `timetable-app`, `timetable-it` | todo |
| 3 | Static checks: Spotless, Error Prone + NullAway, ArchUnit BCE rules, JaCoCo gate, PIT profile | todo |
| 4 | `scripts/`: bootstrap, up, down, run, gen, test, db, doctor | todo |
| 5 | OpenAPI contract (`timetable-api/src/main/openapi/openapi.yaml`) → generated JAX-RS interfaces and DTOs | todo |
| 6 | Flyway schema + room catalog seed; jOOQ classes generated from the migrations | todo |
| 7 | `dataset` component: parse perfokarta JSON, normalize rooms, weeks, groups, union streams → lessons | todo |
| 8 | `planning` component: time grid, planning entities, ported constraints + ConstraintVerifier tests | todo |
| 9 | New constraints R1–R13, each with its own ConstraintVerifier tests | todo |
| 10 | Solver service: async solve, progress, score, explanation of hard violations; persisted result | todo |
| 11 | `export` component: sheets in the official layout, HTML export | todo |
| 12 | REST boundaries + `@QuarkusTest` component tests; end-to-end generation test on `data/ai-sit.json` | todo |
| 13 | `timetable-it`: black-box test against the packaged app + Postgres (Testcontainers) | todo |
| 14 | Frontend: Vite + React + TS + MUI, client generated from OpenAPI; import, generate, view, search/filter, export | todo |
| 15 | Docs: spec (EARS + Gherkin), ADRs, architecture notes; coverage + mutation gates green; summary | todo |

## In progress

- Step 2.

## Decisions

## Assumptions

## Open questions
