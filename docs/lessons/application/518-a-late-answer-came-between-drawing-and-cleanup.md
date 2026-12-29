---
date: 2026-12-29
---
# A late answer came after the drawing but before the effect cleanup (#518, PR #804)

Resets had moved from effects into rendering. An answer for the former timetable that came after the new one was drawn, but before the cleanup had set `current = false`, was still stored, and no later reset removed it.
**Rule:** keep what a call answers, also its error, together with what was asked, and show it only when that is still the present question; the `current` flag alone is not enough. `act` and `fireEvent` run the effects at once and hide this: release the answer in a `useLayoutEffect` without `act` (`useFilterOptions.test.ts`).
