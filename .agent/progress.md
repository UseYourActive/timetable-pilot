# Progress #401

## Done
- `notBefore(body)` and `unreadableNotBefore(body)` in `tools/orchestrator/decide.mjs`; `early(issue)` holds a ticket in the
  three places of `waitsFor` (open PR, unfinished work, new work). The ticket writer of a blocked ticket still runs.
- `decideWithReasons` returns `warnings` (unreadable lines); `run.mjs` prints them as `::warning::` and in the step summary.
- Reason `not-before` in the status table (`waiting.mjs`), so a held ticket does not show as "not ready".
- Tests: `decide.test.mjs` (4 new), `waiting.test.mjs` (1 new). Docs: `docs/agents/README.md`, `agents/roles/ticket-writer.md`.

## Assumptions
- A date-time without zone counts as UTC; markup (backticks, `*`) around the date is ignored; only lines that start with
  `Not before:` count (like `Depends on:`).
- An unreadable line next to a readable one: the readable one holds, the unreadable one is still warned about.
- #321 is closed, so the small reason "waits until <date>" was added to the status table here instead of leaving a wrong
  reason ("not ready"); out-of-scope text named #321 only because it was open when the ticket was written.
- `warnings` is missing from the result when the orchestrator is switched off, to keep the existing test in `waiting.test.mjs` unchanged.

## Next
- Nothing; CI.
