---
date: 2026-12-28
---
# `npx` in a workflow failed the SonarQube security gate ([#50](https://github.com/UseYourActive/timetable-pilot/issues/50))

`npx playwright install --with-deps chromium` in `ci.yml` raised githubactions:S6505 ("npx can install packages on demand") and S8543 (no exact version), and the security rating of the PR dropped to C.
**Rule:** in a workflow, run a tool of the lock file through an npm script (`npm run e2e:browser`), never through `npx`; a tool outside it gets a small `package.json` and lock file of its own and `npm ci --prefix <dir> --ignore-scripts` (as `tools/agent-eval/cli`), because Scorecard reports `npm install -g <name>@<version>` as not pinned by hash (#466).
