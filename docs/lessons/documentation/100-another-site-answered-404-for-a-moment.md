---
date: 2026-12-28
---
# Another site answered 404 for a moment ([#100](https://github.com/UseYourActive/timetable-pilot/issues/100), docs check)

smartscope.blog answered 404 to the docs job and 200 to the same request a few minutes later. A pause and a second try did not help: the article had been removed. Its origin answered 404 (seen with a query added, `?x=1`), and only CDN copies still in cache (header `age` of 19 hours) answered 200, so the answer depended on which edge was asked.
**Rule:** a not found from another site counts only when it repeats after a pause. Before calling a 404 flaky, ask the page with a query added (`?x=1`): a 404 there means the page is gone, and the link is replaced, never ignored.
