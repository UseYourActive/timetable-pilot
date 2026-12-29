---
date: 2026-12-29
---
# A browser test looked for a class that only some plans have ([#295](https://github.com/UseYourActive/timetable-pilot/issues/295))

The editing test needed a class that one arrow key moves onto another class. The first draft had one, the next had none: every plan of a few seconds is different.
**Rule:** a test on a fresh plan asks the server for a fitting class (`firstMove` in `editing.spec.ts`) among enough moves, and never relies on what the last plan looked like. Run it several times before trusting it.
