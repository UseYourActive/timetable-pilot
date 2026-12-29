---
status: accepted
date: 2026-12-25
decision-makers: Alex Orozov
---

# Autonomous agents on GitHub Actions

## Context and Problem Statement

Work should move from idea to merged code with as little human attention as possible, with the laptop off, and survive running out of tokens.

## Considered Options

* A command a person runs per ticket
* An LLM orchestrator that supervises other agents
* A deterministic orchestrator that starts single roles, several at once

## Decision Outcome

**A deterministic orchestrator.** Plain, tested code reads issues, PRs and checks, and decides the next step; a language model is used only inside a role. State lives in GitHub, so any run can stop and another can continue. Agents merge their own PRs once every required check is green, with no retry limit. Agents may change workflows and prompts, but a guard that runs from `main` blocks changes that weaken the checks, and agents cannot change repository settings.

Ideas for new features come from an agent too, but a separate agent judges them, so nothing approves its own proposal. A check every 30 minutes moves work that no other workflow would move. A pulse that starts its own successor is the clock, because the schedules of GitHub did not start reliably. A reached plan limit is one common state on the data branch, tried by one run for all (#323); it runs out by itself, so a lost answer cannot stop the agents.

Every run leaves a small record (role, ticket, reason, duration, turns, tokens, result) on the data branch `agent-runs`, which shares no history with `main` and is never merged. A branch was chosen over a run artifact: artifacts expire after 90 days and must be downloaded one run at a time, while one fetch of the branch gives every record. One file per run means parallel runs never conflict. The improver starts from their summary.

Roles and prompts are tested too: a PR that changes `agents/` plays fixed example tasks from real tickets with the roles of `main` and of the PR, judges the results with scripts instead of a model, and comments both within a fixed budget ([Tests for the agents](../agents/evaluation.md)). Tasks and judges come from `main`, so a PR cannot change how it is judged.

Several agents work at the same time, each on its own ticket and branch. Nothing is merged without a test on top of the newest `main`, so two changes that are fine alone cannot break `main` together. At first each PR got its own test run, one after the other. Since 2026-12-28 approved PRs are tested together and then merged (#368), because seven of them waited about 30 minutes each. Leaving out the test when two PRs seem unrelated was rejected: it would trust a list of paths instead of a test. Seven independent PRs need one test run; when the common test fails, the first PR of the train is tested alone and lands or goes back to its builder, and the rest travel on together. The PR that keeps the most tickets waiting goes first, for landing and for repairs (#618): on 2026-12-28 one PR held 20 of the 50 tickets that waited for a file, while the order went by age only. PRs older than a day still go before all but the repair of a red `main`, so none waits for ever. A red `main` stops all landing except a PR that is green on top of it, because a train on a red `main` would fail for `main`'s fault and send a good PR back. The median time from approval to merge went from 15 to 11 minutes (20 PRs each, `tools/orchestrator/merge-times.mjs`). Reviews stay valid when only `main` was merged into the branch, by GitHub or by a builder. For a builder's merge a script proves from the files that it added nothing of its own, and whatever it cannot prove is reviewed again (#816): a needless review costs tokens, a wrongly kept approval lets unseen code in ([the rule](../agents/README.md#reviews-after-a-merge-of-main)).

A ticket counts as done only with a proof for every acceptance criterion, decided by a script, not by the builder's word. The code reviewer repeats or reads each proof and confirms or rejects it, and the orchestrator ticks the criteria when it merges ([proofs](../agents/README.md#proof-for-every-acceptance-criterion), ticket 96).

### Consequences

* Good: cheap, predictable, resumable, and nobody has to approve anything.
* Good: every run starts on an empty machine, so a tested setup builds and starts the branch in the background before the model starts, and a quick check runs only the checks of the changed files (ticket 95, [workspace](../agents/workspace.md)).
* Bad: quality rests on the checks, so weak tests let weak code in. Endless retries can use up the budget, so spending limits are set outside the agents' reach.
* Bad: a library whose maintainers ask not to be used by AI coding agents must be held back or replaced. jqwik asks this from 1.10 on, so it stays on 1.9.x and Dependabot ignores 1.10 and later (ticket 72). Look again if the maintainers withdraw the clause or the product owner decides it does not apply here.
