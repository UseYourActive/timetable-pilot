---
date: 2026-12-28
---
# One CI run is no median, and `main` does not show what a pull request waits for (2026-12-28, #432 review)

The first run of `container` took 3.65 min, the next three 4.35, 4.60 and 4.23: background work on the same 4 cores made the plugin step take 18 to 59 s instead of 10. The README named `backend` as the longest job from three runs on `main`, where the mutation shards had been left out.
**Rule:** a time target is met by the median of at least three CI runs, never by one or by an agent's runner. The longest job of a pull request is read from pull request runs in which every job ran. When steps overlap, compare each with its time alone: extra work on busy cores lengthens the longest path.
