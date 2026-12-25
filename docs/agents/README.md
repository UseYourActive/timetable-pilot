# How the agents work

You write an idea; the rest happens on GitHub. Decision record: [ADR 0011](../decisions/0011-autonomous-agents.md).

```mermaid
flowchart TD
  Idea[Issue labelled idea] --> Writer[Ticket writer]
  Writer --> Ready[Ticket: agent:ready]
  Ready --> Build[Builder commits to feature branch]
  Build --> PR[Pull request]
  PR --> CI{CI and gate guard}
  CI -- failed --> Build
  CI -- same failure again --> Debug[Debugger]
  Debug --> PR
  CI -- green --> Review{Reviewers}
  Review -- changes requested --> Build
  Review -- approved --> Merge[Merge and close ticket]
  Merge --> Ready
```

## Labels

| Label | Meaning |
| --- | --- |
| `idea` | Raw idea; the ticket writer splits it into tickets |
| `agent:ready` | Complete ticket; starts when its dependencies are closed |
| `agent:working` | An agent has started it |
| `agent:waiting` | Out of tokens or stuck; retried after 30 minutes, without limit |
| `role:*` | Which builder does it |
| `P0`–`P3` | Priority; lower goes first |

## What keeps it safe
- `main` accepts only PRs with green `ci-ok` and `gate-guard`. The orchestrator merges a ticket PR only when its reviewers approved the newest commit too.
- The gate guard runs from `main` and rejects PRs that remove tests, lower thresholds or loosen CI. It catches the common ways, not every possible one.
- The model has read-only access to the repository. Tested scripts push, open PRs and merge.
- Only text from people with write access, and from the agents, counts as instructions.

## Running out of tokens
Commits are pushed every two minutes, and progress notes are kept in one comment on the ticket. The subscription plan is used first. The backup API key is used only when the plan is at its limit or cannot log in.

## Switches

| Repository variable | Effect |
| --- | --- |
| `AGENTS_ENABLED` | `true` runs the agents; anything else stops them after the current run |
| `AGENT_MODEL` | Model of all agents |

Setup steps: [setup](setup.md).
