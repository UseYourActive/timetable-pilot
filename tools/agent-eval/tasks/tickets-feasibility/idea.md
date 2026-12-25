# Idea #87: Pre-flight check before generating: show impossible input before the solver runs

## Problem
Planners find out that input is impossible only after waiting for the solver. On the whole university it stops at -51 hard after 5 minutes, and 30 of those points come from groups whose weekly load cannot fit (Q001, #21). The check that finds this, `WeeklyLoadCheck`, is a manual main() in the test sources that nobody in the UI can run. `ImportResult.warnings` covers only reading problems. There is no check that a lesson has any room of the right type, size and multimedia (R12). There is also no check that a teacher's fixed commitments (R11) and their lessons together fit into the weekly grid.

## Idea
A `Feasibility` check in `planning/control` runs on the imported dataset in under a second. It lists findings that make zero hard violations impossible, each with its cause and the rule it breaks: a subgroup over 30 hours in some week (with the peak week); a teacher whose lessons need more hours than the grid minus their memberships leaves free; a lesson that no room in the catalogue can take; a union stream larger than the largest hall. The Generate page shows the list with counts before 'Start'. Each finding links to the group, teacher or lesson, and the page says 'best possible hard score ≈ -N'. Generation is still allowed. Afterwards, the violation explanation marks which hard violations were already predicted, so planners can tell 'bad input' from 'solver did not find it'.

## Benefit
The planner sees in seconds what would otherwise cost a 5–10 minute run. On zimen-export it should predict at least the 30 hard points from R6 that are known today. Success: predicted minimum hard points are within a few of what the solver reaches, and every remaining unexplained hard violation is a real solver or rule issue.

## Effort
Backend: one control class with unit tests (move the logic of WeeklyLoadCheck and add the room and teacher checks), and one endpoint `GET /datasets/{id}/feasibility` in openapi.yaml with a component test. Frontend: a findings panel on GeneratePage with a Vitest test. About 2 tickets: checks and API, then the UI with the link to the explanation. #21 is separate: it changes the limit, while this one reports what cannot fit.
