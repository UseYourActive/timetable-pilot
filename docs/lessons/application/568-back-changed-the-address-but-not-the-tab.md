---
date: 2026-12-29
---
# Back changed the address but not the tab, only in Chrome (2026-12-29, [#568](https://github.com/UseYourActive/timetable-pilot/issues/568))

The client followed the address with `hashchange`. Chrome sends none when two entries of the history differ in the query string as well as in the hash (`#import` and `?course=2#search`); jsdom does, so the tests were green.
**Rule:** follow the history with `popstate`, and try back and forward in a real browser, also between entries with different filters. The test "follows back and forward between entries that also differ in the filters" covers it.
