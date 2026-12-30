---
date: 2026-12-30
---
# A browser test looked for a class on a sheet that was not shown yet ([#885](https://github.com/UseYourActive/timetable-pilot/issues/885))

`lesson-cancellation.spec.ts` chose a class from all sheets of the timetable, but the page shows only the first 10 until „Покажи още“. A new planning rule gave another timetable, the teacher had 37 sheets, and the text was on a later one. The test now also filters by the specialty of the class and checks that no sheet is left out.
On the PR of [#963](https://github.com/UseYourActive/timetable-pilot/issues/963) another timetable gave the teacher two labs of one subject in one room on one day, and `.first()` marked the lab of another specialty. The test now also finds the row by its start.
**Rule:** a browser test on a generated timetable must bring its own class into view with filters, and find it by everything that tells it apart, the time included, never with `.first()`; which sheets come first changes with every planning rule.
