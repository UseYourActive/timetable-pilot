# How the agents work

You write an idea; the rest happens on GitHub. Decision record: [ADR 0011](../decisions/0011-autonomous-agents.md).

```mermaid
flowchart TD
  Innovator[Idea agent, every day] --> Judge{Judge}
  Judge -- rejected --> Reasons[Closed with reasons]
  Reasons -.-> Innovator
  Judge -- accepted --> Writer
  Idea[Your issue labelled idea] --> Writer[Ticket writer]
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
| `idea:proposed` | Idea of the idea agent; waits for the judge |
| `improvement` | Comes from the idea loop. At 10 open ones the idea agent pauses |
| `needs-owner` | Only the owner can do this |
| `agent:ready` | Complete ticket; starts when its dependencies are closed |
| `agent:working` | An agent has started it |
| `agent:waiting` | Out of tokens or stuck; retried after 30 minutes, without limit |
| `role:*` | Which builder does it |
| `P0`–`P3` | Priority; lower goes first |

## Working in parallel
Up to three agents work at the same time (variable `AGENTS_PARALLEL`), each on its own ticket and branch. Tickets for different roles start first, because they rarely touch the same files. All reviews of a PR run together.

Merging is one after the other: the next approved PR gets the newest `main`, is tested again, and is merged. Its reviews stay valid, because nothing in the PR itself has changed. When the plan's limit is reached, the waiting tickets keep their places, so no further tickets are started.

A higher number finishes sooner and reaches the limit of the plan sooner.

## New ideas
Every day an idea agent looks at the application from a different side and proposes at most three improvements. A second agent, which did not write them, checks the claims and accepts or rejects each one. Accepted ideas become tickets with low priority, so the annotation comes first. Rejected ideas are closed with the reasons, which the idea agent reads before its next proposal. To overrule the judge, reopen the idea with the label `idea`; to stop an idea, close it.

## The thesis text
A thesis writer drafts one section per ticket in `thesis/`, and an examiner checks every statement against the code, the measurements and the sources. A script builds the Word file from the official template. The author reads and corrects every chapter and writes the personal parts, which are marked `[АВТОР: …]`.

## Nothing stays stuck
`unstick.yml` looks every hour for work that nothing else would move:

| Found | What happens |
| --- | --- |
| Dependency analysis failed, or its merge was lost | Analysed again, up to three times a day; then a ticket for the debugger |
| Safe update whose checks fail | Tested again once; then its ticket goes to a builder |
| Update finished by a ticket | The old Dependabot PR is closed |
| Branch of a closed PR | Deleted; the PR can restore it |
| Failed workflow on `main` | Run again once; then an urgent ticket |
| PR of a scheduled agent that fails for a day | Closed; the next run starts again |
| Nothing merged for two days | A ticket for the owner with the likely causes |

A ticket PR that fails for more than a day is still not given up. It pauses for three hours between attempts, and other tickets go on meanwhile.

## What keeps it safe
- `main` accepts only PRs with green `ci-ok` and `gate-guard`. The orchestrator merges a ticket PR only when its reviewers approved the newest commit too.
- The gate guard runs from `main` and rejects PRs that remove tests, lower thresholds or loosen CI. It catches the common ways, not every possible one.
- The model has read-only access to the repository. Tested scripts push, open PRs and merge.
- Only text from people with write access, and from the agents, counts as instructions.

## Running out of tokens
Commits are pushed every two minutes, and progress notes are kept in one comment on the ticket. The subscription plan is used first. The backup API key is used only when the plan is at its limit or cannot log in.

A run that stops halfway does not lose its work: the last step commits what is left (`wip: save unfinished work`) and pushes it, `finish.mjs` saves the progress notes on the ticket and sets `agent:waiting`, and after 30 minutes the orchestrator starts the same role again with the task `resume`, which continues from the notes and the commits.

### Rehearsing it
Start the **Agent** workflow by hand with `rehearse-limit` ticked (role, issue and reason `start` as usual). `rehearse-limit.sh` watches the branch; once the first commit of the run is on GitHub, it stops the model, so the run ends as if the plan had reached its limit. The rehearsal never uses the backup key, its run name ends in `· rehearsal`, and the model step times out after 15 minutes if nothing was pushed by then. The orchestrator never sets the switch (`dispatchInputs`, tested in `run-result.test.mjs`).

Afterwards check: the branch holds the run's commits, the ticket has the progress comment and `agent:waiting`. About 30 minutes later the orchestrator starts a `resume` run; its first commit follows the rehearsal's commits instead of replacing them. Link both runs in the PR.

## Switches

| Repository variable | Effect |
| --- | --- |
| `AGENTS_ENABLED` | `true` runs the agents; anything else stops them after the current run |
| `AGENTS_PARALLEL` | How many agents work at the same time; 3 when not set |
| `AGENT_MODEL` | Model of all agents |

Setup steps: [setup](setup.md).
