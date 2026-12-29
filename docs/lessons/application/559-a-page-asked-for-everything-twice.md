---
date: 2026-12-29
---
# A page asked for everything twice, and its test failed at random (#559, run 52407100664)

Two tests that hold an answer back failed only on a busy runner. 300 ms after opening, the search field of `TimetablesPage` stored an equal but new `query` object, so the page read the sheets again and dropped the answer that the test was holding.
**Rule:** an update of a state that effects depend on returns the same object when nothing changed. When a held answer is never shown, count the requests before making a wait longer. The test 'reads the sheets once when the page opens' covers it.
