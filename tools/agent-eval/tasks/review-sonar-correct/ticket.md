# Ticket #77: Let agents read and fix SonarQube findings

## Goal
Give the agents the findings of SonarQube, so that they fix what it reports on their pull request and work through the older findings.

## Why
A quality gate that only says "failed" makes an agent guess. With the findings at hand it fixes the right line the first time.

## Current state
CI runs the scanner for the two backend modules once the token exists. Agents read only the logs of failed checks; `frontend` is not analysed.

## In scope
- A tool (MCP server) that lets the model read findings and the quality gate
- Analysis of `frontend` with its test coverage
- A scheduled script that turns older findings into tickets

## Out of scope
- Lowering the quality gate
- Marking findings as "won't fix" automatically

## Suggested steps
1. Look for the official MCP server of SonarQube first, and pin its version
2. Add it to `agents/mcp/build.json` and to the tools allowed in `agent.yml`, with a token that can only read
3. Extend the scan to `frontend`
4. Write the script for older findings as a pure, tested function plus a thin GitHub part, like `unstick.mjs`

## Acceptance criteria
- [ ] An agent whose PR fails the quality gate sees the findings with file and line
- [ ] The client code and its coverage are analysed as well
- [ ] Findings that existed before become tickets, the most serious first, at most three open at a time
- [ ] The token given to the model can only read

## Tests
- Unit test: findings are grouped into tickets, the most serious first, never more than three open and none twice
- A run on a PR with a planted problem shows that the agent reads and fixes it; link it in the PR

## Where to look
- [`agents/mcp/build.json`](https://github.com/UseYourActive/timetable-pilot/blob/main/agents/mcp/build.json)
- [`.github/workflows/agent.yml`](https://github.com/UseYourActive/timetable-pilot/blob/main/.github/workflows/agent.yml)
- [`.github/workflows/ci.yml`](https://github.com/UseYourActive/timetable-pilot/blob/main/.github/workflows/ci.yml)
- [`tools/orchestrator/unstick.mjs`](https://github.com/UseYourActive/timetable-pilot/blob/main/tools/orchestrator/unstick.mjs)

## Docs to update
- [`docs/agents`](https://github.com/UseYourActive/timetable-pilot/tree/main/docs/agents)

## References
- [0011: Autonomous agents on GitHub Actions](https://github.com/UseYourActive/timetable-pilot/blob/main/docs/decisions/0011-autonomous-agents.md)

## Dependencies
Depends on: #76
