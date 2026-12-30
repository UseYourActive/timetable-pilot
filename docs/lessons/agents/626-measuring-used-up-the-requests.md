---
date: 2026-12-30
---
# Measuring the agents used up their requests to GitHub ([#626](https://github.com/UseYourActive/timetable-pilot/issues/626))

A run compared several stretches with `machines.mjs`, about 600 requests each, and read all runs of a day and a half beside them. After six minutes, at 12:16 UTC, the 5,000 requests an hour of the App were gone, for every agent until 12:52. `gh api rate_limit` still showed 4,900 left, because it reported another count than the calls that failed.
**Rule:** before measuring, add up the requests of all commands and stay below 2,000 an hour; save each output to a file and work from it. To see what is left, read the header `x-ratelimit-remaining` of a real answer, not `rate_limit`.
