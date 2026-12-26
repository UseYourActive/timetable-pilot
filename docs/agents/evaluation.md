# Tests for the agents

A change to a role can make an agent worse while it reads well. Fixed example tasks show it: they are played with the current roles, and the results are compared with the stored ones of `main` (`.github/workflows/agent-eval.yml`). Code: `tools/agent-eval/`.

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

## When the tasks are played
**Off by default.** Nothing is played, not even by hand, until the owner sets the repository variable `AGENT_EVAL_ENABLED` to `true`. No agent may set it. When it is on:

| Test | When | Tasks | At most |
| --- | --- | --- | ---: |
| Big | by hand: after large changes to the agents or a new model | all, once | $20 |
| Small | every week, started by the pulse | 3: a builder, the code reviewer and the ticket writer; those tested longest ago first | $6 |
| Change | once, when a PR that changes files in `agents/roles` is opened | up to 3 of the changed roles | $6 |

Small tests and changes together use at most $12 in seven days; `budget.mjs` counts the stored results and plays nothing when the limit is reached. The dollars are what the same work would cost through the API. The tests run on the plan of the agents, so they are a share of its limits, not a payment. The first task without an answer, for example because the limit of the plan is reached, ends the test and is not counted.

Results are kept in `evals/` on the branch `agent-runs`. A task more than 10 points below the mean of its last three results on `main` is marked `⚠ worse`. Results vary, so one bad result is a hint: a weekly test that got worse is repeated once and then becomes a ticket. A PR shows the table as a comment; it is no required check.

Tasks, judges and runner always come from `main`, so a PR cannot change how it is judged through them. The workflow file itself comes from the PR on `pull_request` events; only branches of this repository run it.

Each run works in a fresh repository that holds only the history up to the task's start commit (for reviews: the base and the PR). It has no remote, no other branch and no tag, and `origin/main` is the start commit (the base for reviews). So the merged solution, its tests and the tasks with their hidden tests and planted defects cannot be looked up with `git log`, `git show` or `git fetch`. `eval.test.mjs` checks this on a small repository.

## By hand
```bash
gh workflow run agent-eval.yml -f mode=full
node tools/agent-eval/eval.mjs run --tasks review-sonar-correct --out runs.json   # one task on this computer
```

## Adding a task
Take a merged ticket whose tests show whether the work is right, and keep it small. Copy the tests of the PR to `hidden/` at their paths, write `task.json` like the existing ones, and check that the hidden tests fail at the starting commit and pass at the merge commit.
