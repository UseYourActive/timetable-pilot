# Timetable pilot — agent index

AI-assisted university timetable generator for TU Varna. Full stack: Quarkus + Timefold backend, React + Material UI frontend.

## Read first
- `PROMPT.md` — the current task and when to stop.
- `docs/spec.md` — what to build: input data, planning rules, time grid, UI.
- `docs/blueprint.md` — the engineering rulebook (stack, BCE layout, modules, tests, definition of done, scripts). Follow it exactly.

## Reference material
- `data/ai-sit.json` — real perfokarta export. Use it as test and demo data.
- `docs/data-dictionary.md` — field-by-field notes on that JSON (Bulgarian).
- `docs/reference/example-timetable.png` — the official timetable layout. It is the source of truth for the time grid and output format.
- `docs/reference/old-timetable-generator.xml` — the previous prototype (repomix). Port its constraints and ConstraintVerifier tests; don't copy its structure.

## Working rules
- Commit after every working step (Conventional Commits).
- Run `scripts/test.ps1` before each commit; never commit red.
- Keep `PROGRESS.md` updated: done, in progress, decisions, open questions.
- When something in the spec is ambiguous, pick the most reasonable reading, record it in `PROGRESS.md` under "Assumptions", and continue.
