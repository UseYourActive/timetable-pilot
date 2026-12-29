---
date: 2026-12-28
---
# Another token meant another author (2026-12-28, [#465](https://github.com/UseYourActive/timetable-pilot/issues/465), found in review)

#465 moved `caches.yml` from the job token to a token of the agent App. `cache-record.mjs` finds its comment by the author `github-actions[bot]`, so a comment created by the App would never have been found again: each run would have posted a new one and lost the earlier days. The test stayed green because its fake GitHub always answered with the old author.
**Rule:** before changing the token of a step, search its script for `user.login` and names ending in `[bot]`. A fake GitHub takes the author from the token the workflow really passes.
