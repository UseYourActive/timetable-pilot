---
date: 2026-12-29
---
# A changed class broke a listing of the thesis (2026-12-29, [#533](https://github.com/UseYourActive/timetable-pilot/issues/533), tools check)

Appendix А copies code between two text marks. A new claim query no longer contained the end mark, so the tools check failed, while the quick check of the Java files was green. In `TimetableStore` the end mark had moved into another method: that listing silently grew over half of the class.
**Rule:** after changing a class, search `thesis/chapters` for its file name; correct the marks and the text around each listing, and run `node --test tools/thesis/thesis.test.mjs`. Search the chapters and `thesis/diagrams/*.puml` for the name of the changed behaviour too (here `planning-finished` and „събитие“): the review found a state diagram and two sections that still gave the solver as the only source of the event.
