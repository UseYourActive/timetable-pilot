---
date: 2026-12-30
---
# Pairs that never change were searched after every move ([#902](https://github.com/UseYourActive/timetable-pilot/issues/902))

The exam rules joined all placed exams and filtered the pairs with common students. No planning variable decides that, but Timefold compared an exam with all others after every move: 1072 exams needed 32 s for the first placement, and a harder session still broke a hard rule after 60 s.
**Rule:** build a join that depends on no planning variable with `ConstraintFactory.precompute` and filter for placed entities behind it (`ExamStreams.groupPairs`: 8 times the moves per second); when a solve ends with a broken hard rule, look at the moves per second before the weights.
