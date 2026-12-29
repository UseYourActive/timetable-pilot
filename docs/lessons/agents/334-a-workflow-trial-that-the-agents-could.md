---
date: 2026-12-28
---
# A workflow trial that the agents could not start (2026-12-28, [#334](https://github.com/UseYourActive/timetable-pilot/issues/334))

The ticket asked to start `release.yml` by hand to record its connections; `gh workflow run release.yml --ref <branch>` answered HTTP 403 "Resource not accessible by integration". The agents' token cannot dispatch workflows, and no release had run its image job yet, so there was nothing to record.
**Rule:** a ticket that needs a workflow run gets its evidence from the logs of earlier runs (`gh run view <id> --log`) and from the sources of the steps, and names the first real run that confirms it. Do not plan on `workflow_dispatch` or `gh run rerun` from an agent.
