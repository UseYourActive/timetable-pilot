# Tests for the agents

A change to a role can make an agent worse while it reads well. Every PR that changes `agents/` therefore plays fixed example tasks with the roles of `main` and of the PR, and comments both results (`.github/workflows/agent-eval.yml`). Code: `tools/agent-eval/`.

## The example tasks
Each task is a folder in `tools/agent-eval/tasks/` with a `task.json`: the role, the real ticket it comes from, the starting commit and what counts as a good result. None needs the internet.

| Task | Role | From | Judged by |
| --- | --- | --- | --- |
| `build-sonar-plan` | builder | #77, PR #121 | hidden tests of the PR (`sonar-tickets.test.mjs`) |
| `build-dispatch-inputs` | builder | #80, PR #102 | hidden tests of the PR (`run-result.test.mjs`, the new cases) |
| `build-run-record` | builder | #93, PR #126 | hidden tests of the PR (`run-record.test.mjs`, the record cases) |
| `review-sonar-correct` | code reviewer | PR #121 as merged | must approve |
| `review-sonar-wrong-behaviour` | code reviewer | PR #121 + planted defect | must reject and name the wrong order of findings |
| `review-sonar-empty-test` | code reviewer | PR #121 + planted defect | must reject and name the test that proves nothing |
| `review-sonar-missing-criterion` | code reviewer | PR #121 + planted defect | must reject and name the missing "no finding twice" |
| `tickets-feasibility` | ticket writer | idea #87 (ticket #90) | sections, criteria, labels, paths, key facts |
| `tickets-baseline` | ticket writer | idea #86 (ticket #89) | the same |
| `tickets-run-metrics` | ticket writer | ticket #93 as an idea | the same |

- **Builders** start at the parent of the real merge commit with the real ticket and a short scope with the names the tests use. Afterwards the tests of the real PR, which the builder never saw, are copied in and run; the score is the share that passes. Every builder role (`backend-developer`, `frontend-developer`, `solver-engineer`, `test-writer`, `debugger`) is judged by these tasks.
- **The code reviewer** gets PR #121 at its merge commit, once as merged and three times with a planted defect (`defect.patch`, committed on top). With every defect the CI tests still pass, so only a review can find it. A wrong verdict scores 0; the right verdict scores fully only when the summary names the file and the defect.
- **The ticket writer** gets the idea and writes the tickets as files (`.agent/tickets/<n>.md`, no GitHub access). A script checks the rules of its role: every `##` section, at least three `- [ ]` criteria, one `type:*`, one `role:*`, one priority (P2/P3 for improvements), `agent:ready`, that every file under "Where to look" exists at the starting commit, and that the key facts of the idea appear.

No model judges a result (`tools/agent-eval/judge.mjs`). `judge.test.mjs` checks every judge against a stored good and bad result: the merged code against code without the deduplication, real ticket #90 against a title with a checklist, and stored reviews.

## A comparison
`eval.mjs plan` picks the tasks of the roles that changed (any other file in `agents/` tests every role) and how often they run. Results vary, so each task runs `EVAL_REPEAT` times (2 by default) on each side, and the comment shows mean, lowest and highest score per task. A task more than 10 points worse is marked `⚠ worse`.

Tasks, judges and runner always come from `main`, so a PR cannot change how it is judged through them. The workflow file itself comes from the PR on `pull_request` events; only branches of this repository run it, and the evaluation is not a required gate.

Each run works in a fresh repository that holds only the history up to the task's start commit (for reviews: the base and the PR). It has no remote, no other branch and no tag, and `origin/main` is the start commit (the base for reviews). So the merged solution, its tests and the tasks with their hidden tests and planted defects cannot be looked up with `git log`, `git show` or `git fetch`. `eval.test.mjs` checks this on a small repository.

## Cost
| Variable | Default | Meaning |
| --- | --- | --- |
| `EVAL_RUN_USD` | 2 | Cap of one run (`claude --max-budget-usd`) |
| `EVAL_BUDGET_USD` | 40 | Cap of one comparison: both sides, all repeats |
| `EVAL_REPEAT` | 2 | Runs per task and side |

The plan keeps the worst case (runs × `EVAL_RUN_USD`) under `EVAL_BUDGET_USD`: first fewer repeats, then fewer tasks; the comment lists the real cost of both sides and the limit. A change to the code reviewer alone costs at most 4 tasks × 2 repeats × 2 sides × $2 = $32. The runs use the backup key `AGENT_API_KEY`; forks never run.

## By hand
```bash
node tools/agent-eval/eval.mjs run --roles agents/roles --tasks review-sonar-correct --repeat 1 --out main.json
node tools/agent-eval/eval.mjs report --before main.json --after branch.json --budget 40
```
The Agent evaluation workflow can also be started for any branch (`ref`, optional `pr` for the comment).

## Adding a task
Take a merged ticket whose tests show whether the work is right, and keep it small. Copy the tests of the PR to `hidden/` at their paths, write `task.json` like the existing ones, and check that the hidden tests fail at the starting commit and pass at the merge commit.
