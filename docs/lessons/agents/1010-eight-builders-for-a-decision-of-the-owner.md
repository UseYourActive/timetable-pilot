---
date: 2027-01-01
---
# Eight builders looked at one commit that only the owner could decide about ([#1010](https://github.com/UseYourActive/timetable-pilot/issues/1010))

PR #1004 removed a feature with its tests, so the gate guard rejected it. A builder may not add filler tests or change the guard, so each run ended without a commit, and the orchestrator started the next one: 8 runs in five hours, and the owner was never told. The count of equal failures compares commits, so it never grew.
**Rule:** when a check rejects a decision and not a fault, one look is enough: hand it to the one who can decide, once, and tell them. Every retry needs something that ends it when nothing changes. `guard-owner.mjs` does this for the gate guard, tested in `guard-owner.test.mjs`.
