---
date: 2026-12-28
---
# A shard went red before its first step, because an action could not be downloaded (2026-12-28, [#532](https://github.com/UseYourActive/timetable-pilot/issues/532), run 52297822935)

One of the fourteen mutation shards failed after five minutes in "Prepare all required actions": `codeload.github.com` timed out three times (100 s each) for `actions/setup-java`, so not one mutation ran, and `mutation` and `ci-ok` were red after it. The other thirteen got the same actions within three seconds in the same quarter of an hour.
**Rule:** for a red `mutation`, open the red `mutation-shard` job first. `Failed to download archive ... after 3 attempts` with no step after it is GitHub's network, no finding about the tests; a new commit runs it again, since agents cannot re-run jobs.
