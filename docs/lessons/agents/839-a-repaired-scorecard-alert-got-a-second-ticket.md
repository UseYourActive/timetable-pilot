---
date: 2026-12-29
---
# A repaired Scorecard alert got a second ticket ([#839](https://github.com/UseYourActive/timetable-pilot/issues/839))

Scorecard looked at `main` once, and #467 repaired its two alerts two hours later. Alerts close only at the next weekly scan, but `security-tickets.mjs` took every alert still open a day after its ticket was closed for a failed repair, and opened the same ticket again.
**Rule:** an open alert says something about a repair only when its tool has looked at `main` since; compare the time of the scan with the closing of the ticket (`ticket-upkeep.test.mjs` checks it).
