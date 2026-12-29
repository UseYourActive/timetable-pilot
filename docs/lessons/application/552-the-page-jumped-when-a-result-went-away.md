---
date: 2026-12-28
---
# The page jumped when a result went away ([#552](https://github.com/UseYourActive/timetable-pilot/issues/552), found by the UI test)

A filter or a failed lookup after a found timetable removed the result, the page became shorter than its scroll position, and the browser moved it. The browser tests tried both only on a fresh page, and the case "after a lookup" ran only in jsdom, which has no layout. The repair held the page only when the result went away: a second failed lookup in a row still moved it, because the old message was cleared before the request.
**Rule:** test "the page does not move" in a real browser, scrolled down, while the answer loads and after it, and from every state that the feature itself leaves behind: a result and an error message. Hold the height before the first thing that is removed.
