# AGENTS.md — timetable pilot

Short index for agents (CLAUDE.md points to the same files).

- Task and status: `PROMPT.md`, `PROGRESS.md` (summary, assumptions, open questions).
- What to build: `docs/spec.md`; slice 1 spec with test mapping: `docs/specs/timetable/slice-1.md`.
- How to build: `docs/blueprint.md`; decisions: `docs/decisions/`; architecture: `docs/architecture/`.
- Contract: `timetable-api/src/main/openapi/openapi.yaml` (generates JAX-RS interfaces, DTOs and the TS client).
- Backend: `timetable-app/src/main/java/bg/tuvarna/timetable/<component>/{boundary,control,entity}`;
  constraints in `planning/control/TimetableConstraintProvider.java`; migrations in `src/main/resources/db/migration`.
- Frontend: `frontend/src` (pages, components, generated `api/schema.d.ts`).
- Scripts (PowerShell 7 or 5.1): `scripts/bootstrap.ps1`, `up.ps1`, `run.ps1`, `down.ps1`, `gen.ps1`,
  `test.ps1 [-Fast] [-Mutation]`, `db.ps1`, `doctor.ps1`, `smoke.ps1`.
- Rules: commit after each working step (Conventional Commits), run `scripts/test.ps1` first, never commit red.
