---
date: 2026-12-29
---
# Weekly classes got the hours of the part-time grid ([#553](https://github.com/UseYourActive/timetable-pilot/issues/553), found with real answers)

The contract says that `date` is absent for a weekly class, but the server writes `"date": null`. A check `date !== undefined` took every weekly class for a dated one, and the tests passed because their data left the field out.
**Rule:** test an optional field of an answer for a value (`!!date`, `?? undefined`), not for `undefined`, give a test the `null` too, and look at a new view once with an answer of the real server.
