# Ticket #93: Measure every agent run

## Goal
Record for each agent run how long it took, what it used and how it ended, so that improvements to the agents rest on numbers and not on impressions.

## Why
The improver runs every day and should fix what costs the most. Today it has to guess that from logs, and nobody can say whether its last change helped.

## Current state
GitHub keeps the logs of each run. The model step writes `execution_file` with turns, tokens and duration, and `needsBackup` reads only its last entry. Nothing is collected.

## In scope
- A small record per run, written by `finish.mjs`
- A command that summarises the records
- Use by the improver and later by the status page

## Out of scope
- Charts (status page ticket)
- Paid monitoring services

## Suggested steps
1. Look at a real `execution_file` and choose the fields
2. Store the record as an artifact of the run or on a separate data branch, and explain the choice
3. Write the summary as a pure function with tests
4. Tell the improver in its role to start with the summary

## Acceptance criteria
- [ ] Every run leaves one record: role, ticket, reason, duration, turns, tokens, result
- [ ] A command prints the last 7 days per role: runs, median duration, share finished at the first attempt, rework after review
- [ ] The records do not end up as commits on `main`
- [ ] The improver uses the command and names its numbers in the PR

## Tests
- Unit test: summary of runs that finished, ran out of tokens, crashed or changed nothing
- Unit test: a missing or broken log gives a record with unknown values, not an error

## Where to look
- [`tools/orchestrator/finish.mjs`](https://github.com/UseYourActive/timetable-pilot/blob/main/tools/orchestrator/finish.mjs)
- [`tools/orchestrator/run-result.mjs`](https://github.com/UseYourActive/timetable-pilot/blob/main/tools/orchestrator/run-result.mjs)
- [`.github/workflows/agent.yml`](https://github.com/UseYourActive/timetable-pilot/blob/main/.github/workflows/agent.yml)
- [`agents/roles/improver.md`](https://github.com/UseYourActive/timetable-pilot/blob/main/agents/roles/improver.md)

## Docs to update
- [`docs/agents`](https://github.com/UseYourActive/timetable-pilot/tree/main/docs/agents)

## References
- [0011: Autonomous agents on GitHub Actions](https://github.com/UseYourActive/timetable-pilot/blob/main/docs/decisions/0011-autonomous-agents.md)
- [How the agents work](https://github.com/UseYourActive/timetable-pilot/blob/main/docs/agents/README.md)
