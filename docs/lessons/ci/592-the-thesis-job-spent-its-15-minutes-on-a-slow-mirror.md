---
date: 2026-12-29
---
# The thesis job spent its 15 minutes on a slow Ubuntu mirror ([#592](https://github.com/UseYourActive/timetable-pilot/issues/592), run 52469629126)

`thesis` was cancelled at its limit and `ci-ok` was red after it. `apt-get update` fetched 7 MB in 99 s (70 kB/s), and of the 101 MB for LibreOffice the largest package never arrived, so no diagram, test case or page was checked. It ran from 07:05 to 07:20 UTC; the runs that started at 07:00 and 07:21 built the thesis in one minute.
**Rule:** when `thesis` is cancelled, look at the last line of its log first. A `Get:` line of `apt-get` is the mirror of that runner, no finding about the text; a new commit runs it again, since agents cannot re-run jobs.
