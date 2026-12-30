---
date: 2026-12-30
---
# Two tests got slower with every new test class ([#964](https://github.com/UseYourActive/timetable-pilot/issues/964))

600 saves of the period took 2 s alone and up to 25 s in CI: every save wrote an event for each timetable that earlier classes had left in the shared database. 30 lookups of a student without a timetable took up to 11 s, because each went through all the published timetables or exam schedules. With data of their own both take less than a second in CI (run 52765676350).
**Rule:** the work of a test must not grow with the data of other classes. Give a loop its own data, set that of others aside and put it back, or leave out the observers it does not check, and compare its time in a run of the whole module with its time alone.
