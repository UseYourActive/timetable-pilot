# Progress #327

## Done
- `tools/ci/test-report.mjs` + tests: JUnit XML of Surefire, Vitest, node --test -> one format, step summary, `test-results.json`; always exit 0.
- `tools/ci/unreliable.mjs` + tests: failures on data branch `agent-runs` under `tests/<sha>/`, a later pass of the same commit opens one ticket.
- ci.yml: JUnit reporters, summary steps `if: always()`, artifacts `test-results-<job>` (backend, container, frontend, tools).
- `.github/workflows/unreliable-tests.yml` (workflow_run of CI, code of main, app token for contents+issues).
- `tools/ci/summary-workflow.test.mjs`: placement, always(), rights.
- Docs: failed-ci.md playbook, docs/agents/README.md.
- Every new test seen failing against a deliberate break; check.mjs green.

- CodeQL js/incomplete-multi-character-sanitization (test-report.mjs:45): comment regex replaced by `withoutComments`, a left-to-right scan that puts one space per comment (no `<!--` can be joined, as from `<!<!---->--`) and ends at an unclosed comment; tests seen failing for: no space, unclosed comment kept, comments not removed.

- SonarQube gate (security rating C, githubactions:S7631 at unreliable-tests.yml:27): `actions/checkout` replaced by plain git fetch of main, as in orchestrator.yml; summary-workflow test asserts it (seen failing for another ref and for an added checkout). Lesson added. Sonar MCP was down; read via the public api/issues/search?pullRequest=346.

- Security review (fork text into an `agent:ready` ticket): both fixes. `unreliable-tests.yml` skips runs whose `head_repository.full_name` is not this repository; `ticket()` carries no artifact text: title `Unreliable test in <file> (<fingerprint>)`, file only if it is a plain relative path that exists on main (`placeOf`), job only from `JOBS` else `other`, fingerprint = first 12 hex of sha256(id), also as dedup marker. Tests seen failing for: message in body, name in title, job unchecked, no existence check, no `..` check, no line, fork filter removed. The path regex is defense in depth; the existence check already covers words after a path (that mutation survives, by design). Lesson added.

- Merged origin/main (thesis spell check, #?): ci.yml tools job keeps main's Hunspell install step before the JUnit test run, summary and artifact of #327. Locally 3 tests in tools/thesis/spelling.test.mjs fail without hunspell, the same on plain origin/main; CI installs it.

- Merged origin/main again (#196: backend-services job, client coverage in the frontend job, actions: read on backend). Backend summary now covers api, render, app; new summary + artifact `test-results-backend-services` (export, auth), `backend-services` added to `JOBS`; frontend runs `npm run coverage` with the JUnit reporter, then summary and artifact, then main's client-coverage upload. summary-workflow test: permissions test now allows job blocks with read rights only (seen failing for `actions: write`); backend-services entry seen failing for a wrong `--job`. Locally `npm run coverage -- --reporter=... junit` writes both reports/junit.xml and coverage/lcov.info.

- Merged origin/main a third time (publication ChangeSummary, orchestrator WIP limit): only docs/lessons.md conflicted; both lessons kept (#327 review entry, then main's 2026-12-28 entry).

- backend check failed in 52197712206 with all 927 tests green: the wait step for `backend-services-build` (from #196 on main) timed out after its 5-minute step timeout because backend-services waited 18 min for a runner. Step timeout removed (job timeout of 30 ends a hang, the script stops when the other job ends); test in ci.test.mjs seen failing with the timeout back. Lesson added. main has the same flaw.

## Next
- Wait for the remaining checks (backend, container, mutation shards) and repair what fails.

## Assumptions
- Own script over dorny/test-reporter (checks: write) and EnricoMi/publish-unit-test-result-action (checks: write, pull-requests: write).
- Same commit = head sha of the workflow_run event; passes are not kept, so a pass followed by a failure is found only when a later run passes again.
- Mutation shards (PIT) have no JUnit report and get no summary.