---
date: 2026-12-28
---
# An effect in one line crashed the page only in the real browser (#218 review)

`useEffect(() => ref.current?.scrollIntoView(...), [])` passed its test, because jsdom has no `scrollIntoView`. The Chromium of Playwright returns a value from it, React took that for a cleanup function, and the page went blank with `destroy is not a function`.
**Rule:** an effect that calls a browser function has braces and returns nothing, and the mock of such a function returns what the browser returns. Look at a new effect once in the real browser.
