---
date: 2026-12-28
---
# Standstill twice: no requests to GitHub were left, and the pulse died of it (2026-12-28)

The App of the agents has 5,000 requests an hour for everything. The orchestrator took most of them: six for every open PR in each of its steps, so about 180 with 28 PRs, and all closed tickets as well. From 15:35 to 16:35 UTC it failed for this reason. Since #473 `first-failure.yml` also asked about every running CI three times a minute with the App's token. At 17:20 the limit was reached again, the orchestrator failed, and the last step of the pulse, which starts the next one, failed as well. The hourly schedule meant for this case came only every three to six hours.
**Rule:** what grows with the number of PRs or tickets is read in one question (`pulls.mjs`), and every run of the orchestrator writes how many requests are left. Whatever asks GitHub again and again uses the job token, which has a limit of its own. A step that keeps the automation alive tries again until the limit is renewed. Moving work to another token also moves its requests.
