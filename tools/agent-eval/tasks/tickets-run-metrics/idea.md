# Idea: Measure every agent run

Written from ticket #93 of this project, in the form of an idea.

## Problem
Nobody knows what an agent run costs or how often it succeeds. A run of the Agent workflow ends in `finish.mjs`, which opens the PR, records the review or saves the progress notes, and then forgets everything: role, duration, turns, tokens, whether the plan or the backup key served it, and whether it finished. Without numbers, a change to a role or a prompt cannot be judged, and the improver has nothing to start from.

## Idea
At the end of every run, write one small JSON record per run to a data branch that is never merged (so `main` stays clean): role, ticket, PR, reason, which key served the run, start and end, duration, turns, tokens, cost, model and the result (done, approved, changes requested, unfinished, out of tokens, crashed). The numbers come from the `execution_file` of the model steps. A command prints a summary per role for the last days: runs, median duration, share of first attempts that finished, rework after review, tokens.

## Benefit
The owner and the improver see which roles are expensive or fail often, and a change to a role can be compared with the numbers before it.

## Effort
Node scripts in `tools/orchestrator` with tests, a few lines in `.github/workflows/agent.yml` and `finish.mjs`, and a section in `docs/agents/README.md`. Probably one or two tickets.
