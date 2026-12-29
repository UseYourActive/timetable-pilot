---
date: 2026-12-29
---
# A browser test compared the final score with the rules of the score before (2026-12-29, PR #765, run 52445688171)

Since #560 the page keeps the broken rules of the last score until the answer for a new one comes. `main-path.e2e.ts` read the rules once, right after "Готов" appeared, while that answer was 292 ms away: -33 instead of -31. The page was right a moment later, and `main` was green only by luck.
**Rule:** text read with `allTextContents()` or `textContent()` does not wait. When the page may still show an earlier answer, compare it inside `expect.poll`. To repeat such a race, let a proxy delay the last answer.
