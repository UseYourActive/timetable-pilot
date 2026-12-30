---
date: 2026-12-30
---
# A browser test looked for a class on a sheet that was not shown yet ([#885](https://github.com/UseYourActive/timetable-pilot/issues/885))

`lesson-cancellation.spec.ts` chose a class from all sheets of the timetable, but the page shows only the first 10 until „Покажи още“. A new planning rule gave another timetable, the teacher had 37 sheets, and the text was on a later one. The test now also filters by the specialty of the class and checks that no sheet is left out.
**Rule:** a browser test on a generated timetable must bring its own class into view with filters; which sheets come first changes with every planning rule.
