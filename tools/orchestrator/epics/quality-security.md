## The whole picture
The code is written by many agents in parallel, so mistakes that nobody looks for would stay. Three tools look all the time: CodeQL for security holes, SonarQube for bugs and code that is hard to maintain, and Dependabot for libraries with known holes. A finding helps only when somebody repairs it. This epic is the way from a finding to its repair: alert, ticket, pull request, closed alert.

## Goal
Findings are repaired soon, the most serious first, so that the code can be trusted and shown at the defence.

## Who benefits
- Staff and students, whose timetables and logins the system protects.
- The examiners, who can open the public reports of the repository.
- The agents, who read and change this code every day.

## What it contains
- **CodeQL alerts** on `main` become tickets within two hours, one per rule; critical ones get P0, high ones P1. The first are #154, #155 and #156.
- **SonarQube findings** become tickets once a day, one per rule. The first are #132, #133 and #134.
- **New code** is stopped earlier: a pull request with a serious new alert or a failed quality gate is not merged.

## Already there
CodeQL, the SonarQube quality gate, a scan of the container images, a mutation test with a limit of 80 %, and the scripts that write the tickets.

## Not part of it
- Who may use which function: that is the epic about login and roles.
- Ordinary updates of libraries: they have an epic of their own.
- Switching a rule off to get rid of a finding.

## Done when
This epic never ends. It is in good order when:
- no critical alert is open, and no high alert is older than a few days;
- the SonarQube quality gate of `main` is green;
- every alert dismissed as false has a written reason.

## Depends on and affects
Repairs touch code of every other epic, so they stay small: one rule, one pull request. SonarQube tickets start after the work for the annotation.

## Risks and open questions
- A repair can change behaviour. Every one needs a test that shows the hole is closed.
- Questions S1 and S2 about login tokens and blocked accounts wait for an answer in the open questions.

## Where to read more
- [How the agents work: security alerts]({main}/docs/agents/README.md)
- [Q004 Access control]({main}/docs/quality/Q004-access-control.md)
- [Open questions]({main}/docs/open-questions.md)
