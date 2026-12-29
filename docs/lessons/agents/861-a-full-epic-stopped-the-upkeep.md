---
date: 2026-12-29
---
# A full epic refused the next ticket, and one refused link would have ended the upkeep ([#861](https://github.com/UseYourActive/timetable-pilot/issues/861))

GitHub allows 100 sub-issues for one issue. The epic of the agents reached them, linking #858 was refused with 422, and the loop over the links had no `catch`, so every step after it would have been left out.
**Rule:** count against the limit of an outside service before it is reached, and let one refused item of a list be reported without stopping the others (`ticket-upkeep.test.mjs` checks both).
