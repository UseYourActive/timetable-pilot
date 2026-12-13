Build slice 1 of the timetable pilot described in docs/spec.md, following docs/blueprint.md exactly.

Slice 1 = import the perfokarta JSON → generate the full-time weekly timetable with Timefold (rules R1–R13) → show it in a React + Material UI app with search and filters by teacher, specialty, course and group → HTML export in the official layout (docs/reference/example-timetable.png).

How to work:
1. Run `git init`. Create PROGRESS.md with a plan broken into small steps.
2. Backend: Java 25, Quarkus (newest LTS), Maven multi-module (`timetable-api`, `timetable-app`, `timetable-it`), BCE layout, OpenAPI contract first, Postgres via Quarkus Dev Services, Flyway.
3. Frontend: `frontend/` with Vite + React + TypeScript + Material UI, client generated from the OpenAPI spec.
4. Port the constraints and ConstraintVerifier tests from docs/reference/old-timetable-generator.xml into the new structure, then add the new rules, each with its own tests.
5. Use data/ai-sit.json as the test fixture for import and an end-to-end generation test.
6. PowerShell scripts in `scripts/` per the blueprint (at least bootstrap, up, run, test, gen).
7. Commit after every working step. Run `scripts/test.ps1` before each commit.

Stop when slice 1 meets the blueprint's definition of done and `scripts/run.ps1` starts the backend and frontend so the generated timetable can be browsed locally. Write a short summary at the top of PROGRESS.md: what works, how to run it, assumptions made, and what's left for slice 2.

Not in slice 1: Keycloak, the AI model, part-time planning, deployment, cloud infrastructure.
