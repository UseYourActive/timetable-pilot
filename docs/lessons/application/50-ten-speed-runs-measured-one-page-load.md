---
date: 2026-12-28
---
# Ten speed runs measured one page load (#50)

The Q005 browser check called `page.goto('/#timetables')` once per run. From the second call on the address differed only in the hash, so the page was not loaded again and all ten runs returned the same 196 ms.
**Rule:** a measurement that repeats a page load starts each run from a new document (`about:blank` first, or `page.reload()`), and a spread of exactly zero is read as a broken measurement, not as a fast page.
