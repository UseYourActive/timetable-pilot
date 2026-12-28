# CodeQL with security-extended: the new alerts and their decisions

Ticket #329. The scan uses `security-extended` for all three languages from `.github/codeql/codeql-config.yml`
(`.github/workflows/codeql.yml`, `config-file`). This page lists every alert that the larger set found on top of the
default set, and the decision for each kind: repair, or exclude with a reason.

## How it was measured

CodeQL CLI 2.27.7 (the bundle of the runner), `build-mode: none` as in the workflow, the configuration file above
(paths left out), 4 threads, on the branch of #329 before the repairs. Each database was analysed once with the default
suite (`<language>-code-scanning.qls`) and once with the configuration (`security-extended`).

| Language | Rules default | Rules extended | Alerts default | Alerts extended | Analysis default | Analysis extended | Extra |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `java-kotlin` | 76 | 120 | 0 | 0 | 26 s | 80 s | +54 s |
| `javascript-typescript` | 87 | 103 | 0 | 19 | 28 s | 38 s | +10 s |
| `actions` | 17 | 23 | 0 | 0 | 8 s | 10 s | +2 s |

The languages run as parallel jobs, so a PR waits for the slowest one: about one minute longer (Java), below the limit
of two minutes. The database is built once either way (Java 119 s, JavaScript 17 s, actions 5 s).

## Decisions

| Rule | Alerts | Where | Decision |
| --- | --- | --- | --- |
| `js/file-system-race` (high) | 2 | `tools/thesis/diagrams.mjs`: `existsSync` before the PlantUML jar was written and before an SVG was read | **Repaired.** The SVG is read without a check before (a missing file is `ENOENT`); the cached jar is read and must have its SHA-256, otherwise it is downloaded again. A local rescan reports none. |
| `js/regex/missing-regexp-anchor` (high) | 1 | `tools/guard/guard.mjs:5`, `TEST_FILE = /(^\|\/)src\/test\/\|\.test\.(m?js\|tsx?)$/` | **Repair by the owner.** The precedence is the intended one (a path with `src/test/`, or one that ends in `.test.js`), so the behaviour is right, but `tools/guard/` may only be changed by the owner (gate guard). Grouping both alternatives, `/(?:(?:^\|\/)src\/test\/)\|(?:\.test\.(?:m?js\|tsx?)$)/`, removes the alert (checked locally). Until then the alert stays open and `security-tickets.mjs` writes its ticket. |
| `js/file-access-to-http` (medium) | 6 | `tools/orchestrator/gh.mjs` (the GitHub token from a file as `authorization`), `tools/timetable/sample-check.mjs`, `tools/timetable/server.mjs`, `tools/workspace/setup.mjs` (the sample to the local server) | **Excluded**, reason in the configuration: Node code with a file system exists only in the developer tools, run by people and CI on their own data; sending that file to a server is what they are for. The client runs in the browser and has no file system, the backend is Java. |
| `js/http-to-file-access` (medium) | 11 | `tools/orchestrator/{checks-watch,patch-notes,prepare}.mjs`, `tools/thesis/diagrams.mjs`, `tools/umo/exams.mjs`, `tools/workspace/setup.mjs` | **Excluded**, reason in the configuration: storing what these tools download (issues, check runs, UMO pages, the PlantUML jar with its hash) is their purpose. Text from GitHub that agents read (`prepare.mjs`) is marked as information, never instructions, by the agent rules; that is the safeguard, not the file write. |

No new alert in Java or in the workflows.

## Paths left out

Each with its reason in the configuration: generated code (`**/target/**`, `frontend/src/api/*.d.ts`, `frontend/dist`,
the VitePress cache and output), repaired in its generator; and `tools/agent-eval/fixtures/**`, faults planted on purpose
for the agent evaluation.

## Priority of the low alerts

`security-extended` adds rules of low severity. `security-tickets.mjs` gives critical alerts P0, high P1, medium P2 and
low (also `note` and `recommendation`) P3. P3 tickets go after all others, and at most three of them are open at once
(`LOW_OPEN`), so that they never flood the queue; the rest follow when one is closed.
