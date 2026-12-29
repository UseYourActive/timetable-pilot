---
date: 2026-12-26
---
# English error texts and a silent failure reached the user (#27 review)

The publish dialog showed `e.message` as it was ("Failed to fetch", "HTTP 500"), and a visitor whose list of timetables failed to load was told that nothing was published.
**Rule:** turn a failed call into a Bulgarian sentence with `describeError` (`frontend/src/lib/errors.ts`), and never let an empty state stand in for an error. Test both with a stub that rejects and one that answers 500.
