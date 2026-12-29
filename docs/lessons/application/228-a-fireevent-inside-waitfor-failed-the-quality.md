---
date: 2026-12-27
---
# A `fireEvent` inside `waitFor` failed the quality gate (#228)

A page test opened a select and pressed Escape inside a `waitFor` callback, so the retries clicked again and again. SonarCloud (`typescript:S8985`, "side effects within `waitFor`") rated reliability C and the backend job failed, although all tests passed.
**Rule:** do the clicks before `waitFor` and only read and assert inside it; open a list once, wait for its options, then close it.
