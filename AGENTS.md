# Timetable generator: agent index

University timetable and exam schedule generator for TU Varna (master's thesis). Quarkus + Timefold backend, React + Material UI frontend.

## Sources of truth, in order
1. `docs/annotation.md`: the signed thesis annotation. It is fixed. Code follows it, never the other way round.
2. The GitHub issue you are working on: scope and acceptance criteria.
3. `docs/decisions/` (ADRs) and `docs/quality/` (QDRs).
4. `docs/spec.md`: input data, planning rules, time grid, UI.
5. `docs/blueprint.md`: engineering rules, except where an ADR says otherwise (Java 21, Panache, no cloud).

## Reference material
- `docs/history/pilot-progress.md`: assumptions and answers from the product owner that still apply.
- `docs/lessons/`: what already went wrong and the rule that follows, one file per lesson. Run `node tools/docs/lessons.mjs` before you start, then open what fits your work; add a file when something fails that could happen again (`docs/lessons.md` says how).
- `docs/open-questions.md`: questions without an answer and the values used meanwhile. Add yours here; never claim that data is missing before searching `data/`, `docs/reference/` and umo.tu-varna.bg.
- `docs/reference/exam-findings.md`: the rules seen in the official exam schedules.
- `docs/data-dictionary.md`: fields of the perfokarta export (`data/ai-sit.json`).
- `docs/reference/example-timetable.png`: the official layout; source of truth for the time grid.
- `docs/agents/README.md`: how tickets, agents and merging work.
- `thesis/README.md`: the diploma thesis in Bulgarian: template, rules, outline, text.

## Playbooks
Open one only when your work is of its kind; each ends with the check to run.
- `agents/playbooks/planning-rule.md`: adding or changing a timetable or exam constraint, its level or weight.
- `agents/playbooks/database-change.md`: a new or changed table, column or seed data (migration and mapping).
- `agents/playbooks/rest-endpoint.md`: a new or changed server operation (contract, resource, component test).
- `agents/playbooks/client-page.md`: a new or changed page or component of the web client.
- `agents/playbooks/exporter.md`: a new or changed output format of a solved timetable.
- `agents/playbooks/thesis-after-a-change.md`: your PR changes code or behaviour and also touches `thesis/`; the examiner looks for every passage it made false.
- `agents/playbooks/failed-ci.md`: the checks of your PR are red.

## Working rules
- One ticket, one branch (`feature/<issue>-<short-name>`), one PR. Never push to `main`.
- Conventional Commits. Commit after every working step, so an interrupted run loses nothing; in a run of the agents a script pushes the commits.
- CI is the gate: read its results on the PR and fix what failed. Run single tests locally when it helps; full local builds are not required.
- Never delete, skip or weaken a test, threshold or check to get a green build.
- New behaviour needs tests: unit for `control`/`entity`, component for endpoints, ConstraintVerifier for constraints.
- Structure or behaviour changed? Update the ADRs, diagrams and docs in the same PR.
- Ambiguous ticket? Pick the most reasonable reading, write it down under "Assumptions" (agents: in the progress notes, which a script puts on the ticket), and continue.
- Commits, PRs, comments, code and docs never name an AI tool or model, and carry no co-author or "generated with" lines.

## Where things are
- Contract: `timetable-api/src/main/openapi/openapi.yaml` (generates JAX-RS interfaces, DTOs and the TS client).
- Backend: `timetable-app/src/main/java/bg/tuvarna/timetable/<component>/{boundary,control,entity}`;
  constraints in `planning/control/TimetableConstraintProvider.java`; migrations in `src/main/resources/db/migration`.
- Frontend: `frontend/src` (pages, components, generated `api/schema.d.ts`).
- Scripts (PowerShell 7 or 5.1): `scripts/bootstrap.ps1`, `up.ps1`, `run.ps1`, `down.ps1`, `gen.ps1`,
  `test.ps1 [-Fast] [-Mutation]`, `db.ps1`, `doctor.ps1`, `smoke.ps1`.
- Agents: `docs/agents/README.md`; roles in `agents/roles/`; orchestrator in `tools/orchestrator/`.
- Agent workspace (Linux, `docs/agents/workspace.md`): `node tools/workspace/setup.mjs` installs, builds and starts the server
  with the sample and checks it answers (`--wait` reads the result of the one started before the model, `--stop` ends it).
- Quick check: `node tools/workspace/check.mjs` runs only the checks of the files you changed, within a minute.
