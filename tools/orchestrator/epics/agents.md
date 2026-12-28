## The whole picture
Agents on GitHub build this project: they write tickets, code, reviews and documents, and the author's computer can stay off. That works only while nothing gets stuck, mistakes are noticed, and the shared limits of the author's plan are used for real work. This epic collects everything that makes the agents themselves better. It serves the other epics; it is no part of the application.

## Goal
The agents work without help: nothing gets stuck, faults are noticed within an hour, and finished work costs less of the plan than before.

## Who benefits
- The author, who does not have to watch or approve anything.
- Every other epic, because its tickets are finished sooner and with fewer repairs.

## What it contains
- **Speed:** #99 shortens the checks. Approved PRs are tested together before they are merged (#368); the machines of GitHub that run the checks are the limit now.
- **Better tools:** #78 lets agents look into a filled database, and #79 lets them plan the sample and read the result, instead of guessing.
- **Better instructions:** #98 reworks the role descriptions.
- **An open view:** #81 shows finished, current and waiting work on the site; #100 adds the files visitors expect.
- **Faults of the automation** become tickets here by themselves.

## Already there
The orchestrator, the pulse that wakes it, reviews, merging without a person, a record of every run, playbooks, the check of every acceptance criterion, and a prepared workspace.

## Not part of it
- Features of the application.
- Paid services or a second key. The agents use the author's plan only.
- Tests of the agents that use the plan, unless the author switches them on.

## Done when
This epic never ends. It is in good order when:
- no ticket waits longer than an hour without a visible reason;
- a crashed or repeated run leads to a ticket and not to more runs;
- the share of runs without a result goes down.

## Depends on and affects
Changes here affect every running ticket at once. They are tested with scripts first and merged in small steps.

## Risks and open questions
- A fault in the automation can stop everything or repeat the same run many times. Both have happened; the lessons describe how.
- The limits of the plan are shared by all agents and the author's own work.

## Where to read more
- [How the agents work]({main}/docs/agents/README.md)
- [Lessons]({main}/docs/lessons.md)
- [ADR 0011: autonomous agents]({main}/docs/decisions/0011-autonomous-agents.md)
