# Changelog

All notable changes follow [Keep a Changelog](https://keepachangelog.com/) and Conventional Commits.

## [Unreleased]

### Added
- Architecture in arc42 chapters (`docs/architecture/01-goals.md` to `12-glossary.md`, #22), each with its LikeC4 view or
  Mermaid diagram; `tools/docs/architecture.test.mjs` keeps them and `model.c4` in line with `compose.yaml`.
- Authentication service `timetable-auth` (ADR 0010, #24): login, refresh and logout over Keycloak, role
  assignment for administrators, failed logins limited to 429; refresh token only in an HttpOnly cookie.
- Agents on GitHub Actions: orchestrator, roles, gate guard, dependency analysis, scheduled maintenance.
- CI, nightly mutation tests, image release, ticket and PR templates.
- Mutation tests also on every PR that changes backend code; unit tests for `TimetableService` and
  `DatasetService` bring the mutation score back above 80 % (#139).
- A run stopped while it still waits for a free solver now ends as solved with its input, instead
  of staying "solving" forever (#139).
- Docs site with LikeC4, Mermaid and BPMN diagrams; ADRs 0006-0011 and quality targets Q001-Q005.
- Thesis build (`tools/thesis`): Word file and PDF from `thesis/` with the template's styles, the rule check, and a CI artifact (ADR 0013).

- The server checks Keycloak tokens on every endpoint (#26, Q004): deny by default, rules in
  `docs/architecture/access.md`, published timetables only without login; the export service logs in
  as the Keycloak client `timetable-export` (`EXPORT_CLIENT_SECRET`).

- `CONTRIBUTING.md` and `SECURITY.md` with private reporting; release notes list the merged pull requests grouped
  into features, fixes, updates and other changes; CI checks every link of the markdown files (#100).

### Changed
- Java 21 instead of 25.
- All persistence through Hibernate ORM with Panache; jOOQ and its code generation removed (ADR 0007).

## Slice 1

### Added
- Import of perfokarta exports (union streams, lecture streams, room/week/group normalization, memberships, optional sport input).
- Full-time weekly timetable generation with Timefold (rules R1–R8, R10–R13), progress, stop, score explanation.
- Sheets in the official layout with filters by teacher, specialty, course, group and free-text search; HTML export.
- React + Material UI frontend with a client generated from the OpenAPI contract.
- Flyway schema and seeded room catalog; jOOQ classes generated from the migrations.
- Unit, ConstraintVerifier, @QuarkusTest component and Testcontainers black-box tests; coverage and mutation gates.
- `scripts/` contract: bootstrap, up, down, run, gen, test, db, doctor, smoke.
