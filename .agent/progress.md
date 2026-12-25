# Progress: #94 Tests for the agents themselves

## Done
- `tools/agent-eval/tasks/`: 3 builder tasks (#77, #80, #93, hidden tests of the real PRs), 4 code-reviewer tasks on PR #121
  (correct PR + planted wrong behaviour, empty test, missing criterion; `defect.patch`), 3 ticket-writer tasks (ideas #86, #87, #93).
- `tools/agent-eval/judge.mjs` + `judge.test.mjs`: build (hidden tests, TAP share), review (verdict + file + defect words), tickets
  (sections, criteria, labels, paths exist, key facts). Each judge accepts a stored good and rejects a stored bad result (fixtures/).

## Next
- `tools/agent-eval/eval.mjs`: runner. Per task and repeat: `git clone --shared` at the commit, roles copied to `.control/agents/roles`,
  prompt from `buildPrompt`, `claude -p --output-format json --json-schema`, judge, cost from `total_cost_usd`; stop at `--budget`.
- `report.mjs` (mean, min-max, cost; before/after table) with tests.
- `.github/workflows/agent-eval.yml`: on PRs changing `agents/**`, runs main roles and PR roles for changed roles only, comments the table.
- Docs: `docs/agents/evaluation.md`, link from README; ADR 0011 note.
- Run with a role made worse on purpose and link that run in the PR (needs the workflow on GitHub).

## Assumptions
- Builder tasks are scoped to the testable part of each real ticket; task.json `scope` and `interface` say which names the hidden tests use.
- Ticket writer in the evaluation writes `.agent/tickets/<n>.md` instead of issues (no GitHub token in the evaluation).
