---
date: 2026-12-29
---
# A changed class broke a listing of the thesis (2026-12-29, [#533](https://github.com/UseYourActive/timetable-pilot/issues/533), tools check)

Appendix А copies code between two text marks. A new claim query no longer contained the end mark, so the tools check failed, while the quick check of the Java files was green. In `TimetableStore` the end mark had moved into another method: that listing silently grew over half of the class.
Since #761 the quick check runs the test of the listings for a cited file, and a listing over 60 lines fails; growth within 60 lines is still not noticed.
**Rule:** after changing a class, search `thesis/chapters` for its file name; correct the marks and the text around each listing, and read what a listing copies when its end mark moved. Search the chapters and `thesis/diagrams/*.puml` for the name of the changed behaviour too (here `planning-finished` and „събитие“): the review found a state diagram and two sections that still gave the solver as the only source of the event.
