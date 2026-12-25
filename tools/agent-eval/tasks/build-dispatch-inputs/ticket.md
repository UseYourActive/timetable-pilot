# Ticket #80: Rehearse running out of tokens

## Goal
Prove with a real run that a ticket survives when the plan reaches its limit: the work is saved and a later run continues it.

## Why
Continuing after the token limit is a main promise of the workflow. The parts are tested one by one, but the whole path has never happened for real.

## Current state
`checkpoint.sh` pushes every two minutes, `finish.mjs` saves the notes and sets `agent:waiting`, and `decide.mjs` resumes after 30 minutes. `needsBackup` recognises the limit from the log.

## In scope
- A switch for manual runs that ends the model step as if the limit was reached
- One real rehearsal on a small ticket
- Fixes for whatever the rehearsal shows

## Out of scope
- The backup API key, which is not set up
- Using up the real limit

## Suggested steps
1. Add an input to `agent.yml` that is off by default and that the orchestrator never sets
2. Let it stop the model step after the first pushed commit
3. Run it on a small ticket and watch the label, branch and notes
4. Let the orchestrator resume, and compare the commits before and after

## Acceptance criteria
- [ ] A manual run can pretend that the plan reached its limit after some commits
- [ ] Afterwards the branch holds the commits, the ticket the progress notes and the label `agent:waiting`
- [ ] The next run continues from there and does not start over
- [ ] Both runs are linked in the PR

## Tests
- Unit test: the orchestrator never sets the switch
- Unit test: a run that ends at the limit leads to `agent:waiting` and later to `resume`
- Links to both real runs in the PR

## Where to look
- [`.github/workflows/agent.yml`](https://github.com/UseYourActive/timetable-pilot/blob/main/.github/workflows/agent.yml)
- [`tools/orchestrator/finish.mjs`](https://github.com/UseYourActive/timetable-pilot/blob/main/tools/orchestrator/finish.mjs)
- [`tools/orchestrator/decide.mjs`](https://github.com/UseYourActive/timetable-pilot/blob/main/tools/orchestrator/decide.mjs)
- [`tools/orchestrator/checkpoint.sh`](https://github.com/UseYourActive/timetable-pilot/blob/main/tools/orchestrator/checkpoint.sh)

## Docs to update
- [`docs/agents`](https://github.com/UseYourActive/timetable-pilot/tree/main/docs/agents)

## References
- [0011: Autonomous agents on GitHub Actions](https://github.com/UseYourActive/timetable-pilot/blob/main/docs/decisions/0011-autonomous-agents.md)
