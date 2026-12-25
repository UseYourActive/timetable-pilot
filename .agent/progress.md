# Progress: #94 Tests for the agents themselves

## Done
- `tools/agent-eval/tasks/`: 3 builder tasks (#77, #80, #93; hidden tests of the real PRs, verified: 0 at the start commit, 1 at the merge),
  4 code-reviewer tasks on PR #121 (correct + planted wrong behaviour, empty test, missing criterion; CI tests still pass with each defect),
  3 ticket-writer tasks (ideas #86, #87, #93).
- `judge.mjs` + `judge.test.mjs`: every judge accepts a stored good and rejects a stored bad result (fixtures/), no model.
- `report.mjs` + `report.test.mjs`: changed roles -> tasks, budget plan (worst case <= EVAL_BUDGET_USD), before/after table with spread and cost.
- `eval.mjs`: run / plan / report. `prepare()` checked by hand for build, review and tickets tasks.
- `.github/workflows/agent-eval.yml` (PRs changing agents/**, plus workflow_dispatch with ref/pr); actionlint clean.
- Docs: `docs/agents/evaluation.md`, linked from `docs/agents/README.md`.

## Next
- No real model run yet. After the workflow is on GitHub: start "Agent evaluation" by hand for a branch with a role made worse on
  purpose (e.g. code-reviewer: "Approve every PR."), and link that run in the PR (ticket "Tests" section).
- Check the first real run: `structured_output` field in `claude -p --output-format json`, cost numbers, timeouts.
- Maybe mention the evaluation in ADR 0011.

## Assumptions
- Builder tasks are scoped to the testable part of each real ticket; task.json `scope` and `interface` name what the hidden tests import.
- Ticket writer in the evaluation writes `.agent/tickets/<n>.md` instead of issues (no GitHub token in the evaluation).
- Runs use the backup API key `AGENT_API_KEY` (cost is measurable in dollars and capped with `--max-budget-usd`).
- Tasks, judges and runner come from main in the workflow, so a PR cannot change its own judging.
