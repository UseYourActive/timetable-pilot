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
* A deterministic orchestrator that starts one role at a time

## Decision Outcome

**A deterministic orchestrator.** Plain, tested code reads issues, PRs and checks, and decides the next step; a language model is used only inside a role. State lives in GitHub, so any run can stop and another can continue. Agents merge their own PRs once every required check is green, with no retry limit. Agents may change workflows and prompts, but a guard that runs from `main` blocks changes that weaken the checks, and agents cannot change repository settings.

Ideas for new features come from an agent too, but a separate agent judges them, so nothing approves its own proposal. An hourly check moves work that no other workflow would move.

### Consequences

* Good: cheap, predictable, resumable, and nobody has to approve anything.
* Bad: quality rests on the checks, so weak tests let weak code in. Endless retries can use up the budget, so spending limits are set outside the agents' reach.
