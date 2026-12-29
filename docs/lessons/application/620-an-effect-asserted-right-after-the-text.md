---
date: 2026-12-28
---
# An effect asserted right after the text appeared failed now and then (#620, run 52325618448)

A test of `ExamsPage` waited for an error with `findByText` and then asserted at once that the page had scrolled to it. The scroll happens in an effect, which React may run after the text is already in the page. The PR did not touch the client; next to other work on the machine 7 of 750 repeats failed, alone none of 200. The same race came back in `AvailabilityPage.test.tsx`, where an effect takes back the `beforeunload` question after a save (#494, run 52442913782): 2 of 150 repeats failed under load.
**Rule:** what an effect does (scroll, focus, a call) is asserted inside `waitFor`, also after a `findBy…`. A failure that comes and goes is repeated under load before and after the repair.
