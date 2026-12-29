---
date: 2026-12-26
---
# A check that runs only at night finds things too late ([#141](https://github.com/UseYourActive/timetable-pilot/pull/141))

The mutation score fell below 80 % through several merged PRs, and only the nightly run noticed.
**Rule:** a threshold that matters is checked on the PR that can break it.
