# History of the CI measurements

The measurements and changes that made the checks of a pull request shorter (#99, #194, #196, #280, #580), in the order they were made. Each entry describes its own day, so older ones are no longer true, such as the number of shards. What holds today is in [Length of CI](README.md#length-of-ci).

## Measurements
PRs are merged after a common test on the newest `main`, so the slowest check sets how many tickets can be
finished in a day (#99).
- The `changes` job (`tools/ci/changes.mjs`) decides from the changed files whether `backend`, `container` and
  `mutation` run. Each of them lists only the paths that cannot affect it (documents, the thesis, the site, agent
  tools, other workflows); any other file runs it, a new or unknown one included. `pom.xml`, `openapi.yaml`, `data/`,
  `ci.yml` and `tools/ci/` run all three. A document a test reads is not paperwork: `docs/architecture/access.md`
  (read by `AccessRulesTest` and `AccessTest`) runs all three, and `keycloak/` (imported by the `timetable-auth`
  tests) runs `backend`. `tools/ci/ci.test.mjs` finds every repository file a Java test reads and fails when a change
  to it would leave out the job of that test. Jobs under a minute always run. On `main` and manual runs everything
  runs.
- `ci-ok` (`tools/ci/gate.mjs`) accepts a skipped job only when `changes` succeeded and said it was not needed. A
  failed or cancelled job, a skip without that reason, or a failed `changes` job fails it.
- Mutation tests are not repeated for the same files (`tools/ci/reuse.mjs`). The `changes` job makes a fingerprint of
  every file they read, of their jobs in `ci.yml` and of their scripts. When the `mutation` job has passed with this
  fingerprint in the last seven days, in this repository and not in a fork, it is left out. Before, a changed
  `.gitignore` or a new step for the documents ran all 14 shards, and so did `main` after each merge: 337 of about
  500 machine minutes of 14 green runs (2026-12-28). Any doubt runs them, and the nightly always runs them all.
- Mutation tests run in parallel: thirteen `mutation-shard` jobs, each with a list of class globs (`-Dpit.classes=...`,
  `-Dpit.excluded=...`) of about 120-210 mutations; the large services, the constraints and the rest of each
  component are separate parts, and the shard `others` takes every component besides planning, exams and datasets,
  so a new component is mutated without a new line. They have no surefire run of their own, because `backend` runs every test of the same
  commit; PIT still runs the unit tests against each mutant. The `mutation` job sums their reports and applies the
  80 % of `timetable-app/pom.xml` to the sum, rounded like PIT (`tools/ci/mutation-score.mjs`). The nightly still runs
  the whole set in one go. A test (`tools/github/workflows.test.mjs`) checks that every class the nightly mutates
  belongs to exactly one shard, so the sum counts the same mutations as one run.
- Measured on 2026-12-26 over the last 20 green runs, before this change: median time to `ci-ok` 17 min; `mutation`
  16 min (its PIT step 15-20 min), `backend` 6 min (verify 5 min, analysis 1 min), `container` 4.5 min, the rest under
  1 min. After the split the limit is the `backend` job: its `verify` step alone takes about 5 minutes.
  Locally (4 cores, 2026-12-26) the whole set took 16.7 min for 1348 mutations (81 %), one shard per component
  7.4 min for `planning` (476), hence the split by class; the shard `planning-service` (155) takes 4.1 min, build included.
- After the change, first CI run of PR #194 ([51940184761](https://github.com/UseYourActive/timetable-pilot/actions/runs/51940184761),
  a server change, so every job ran): 15.9 min from creation to `ci-ok`, of which 8 min waiting for runners before
  `changes` started, and 7.8 min from `changes` to `ci-ok`. `backend` 7.0 min (verify 5.9, client coverage 0.2,
  Sonar 0.7), `container` 5.4 min, the slowest shard 4.9 min (`planning-constraints`, PIT 4.8); the shards that
  started late (no free runner) ended at the same time as `backend`. `mutation` is no longer the limit.
- What limits it now, and why 5 minutes is not reached without weakening a check: the `backend` job's `verify` step
  (static checks, every unit and component test, the coverage gate) alone takes about 6 minutes, and the wait for a
  free runner adds more when several PRs run at once. Splitting `verify` (component tests in their own job or in
  parallel forks, the coverage reports merged before the gate) is left for the follow-up ticket #196; it changes how the
  coverage gate is computed and needs its own proof that the gate counts the same lines.
- Second run ([51942415707](https://github.com/UseYourActive/timetable-pilot/actions/runs/51942415707), server
  change): 7.3 min to `ci-ok`; `backend` 6.7 min (verify 5.5: `app` 3.8, then `export` 0.5 and `auth` 0.9 one after
  the other), slowest shard 5.7 min (`planning-constraints`). Median of the two runs: 11.6 min.
- Since then `verify` builds the modules in parallel (`-T 1C`): `export` and `auth` do not depend on `app`, so they
  run next to it instead of after it (every module keeps its own tests and coverage gate, and
  every Quarkus test takes a free port, `quarkus.http.test-port=0`). The rest is in `app`'s tests, two of which take
  80 s and 30 s (`OfficialExam*`, `ExamServ*` in `exams/control`), and in the planning-constraints shard; both are
  left for the follow-up ticket #196.
- Third run ([51944125491](https://github.com/UseYourActive/timetable-pilot/actions/runs/51944125491), with `-T 1C`):
  verify 5.2 min instead of 5.5 (the modules share the 4 cores, so less than the 1.4 min they took one after the
  other), `backend` 6.2 min; four of the nine shards waited 2-6 min for a free runner, because other PRs ran at the
  same time. The number of free runners therefore limits the time to `ci-ok` as much as the slowest job.
- Fourth run ([51945220025](https://github.com/UseYourActive/timetable-pilot/actions/runs/51945220025), complete,
  server change): 13.3 min from creation to `ci-ok`, 10 min from the first job start; `backend` 7.0 min, `container`
  4.6 min, shards 2.4-5.4 min each, but `exams-constraints` got a runner only 4 min after the others started.
- Fifth run ([51947253329](https://github.com/UseYourActive/timetable-pilot/actions/runs/51947253329), complete,
  server change): 9.6 min to `ci-ok`; `backend` 7.1 min (verify 5.75, client coverage 0.3, Sonar 0.8), `container`
  6.1 min.
- Sixth run ([51948925652](https://github.com/UseYourActive/timetable-pilot/actions/runs/51948925652), complete,
  server change): 19.4 min to `ci-ok`; `backend` 5.4 min, `container` 6.1 min, shards 2.3-5.4 min each, but the
  last shard got a runner 8 min after the first, and `mutation` and `ci-ok` waited another 3 and 2 min for one.
- Before and after, server changes (every job runs): median to `ci-ok` 17 min over 20 runs before, 13.3 min over the
  five complete runs of PR #194 after (15.9, 7.3, 13.3, 9.6, 19.4). Without waiting for runners the length is the longest
  job, `backend` at 6-7 min and `container` at 5-6 min, so 5 minutes is not reached for a server change until #196
  splits `verify` and shortens `container` (which builds the server a second time). A document or
  client change leaves out `backend`, `container` and the shards, and its longest job (`frontend`, `docs`) takes under
  1 minute; runs of such PRs exist only once this change is on `main`, because the diff of PR #194 itself contains
  `ci.yml` and therefore runs everything.
- #196, first steps (the measurements before and after belong to its PR): the two exam solver tests (tag `solve`,
  `ExamServiceTest` 30 s and `OfficialExamSessionSolveTest` 60 + 20 s) are marked `@Execution(CONCURRENT)` and run
  next to the other tests of `app` instead of after them (`timetable-app/src/test/resources/junit-platform.properties`:
  every other class still runs one after the other, so the Quarkus tests are unchanged). Each solver keeps its full
  time limit and its checks; locally (4 cores) they and two component tests took 1.7 min instead of about 3. The
  client coverage for the analysis was built in the background while `verify` ran (a later step waited for it and
  failed with it); it has since moved to the `frontend` job, see "#196, the client coverage" below. The shards `planning-constraints` and `exams-constraints` are split by the first letter of the
  rule classes; `*-rest` takes the remaining rules, the provider and the weights, so a new rule needs no new line.
  The coverage gate is unchanged: the same `verify`, the same data files, the same thresholds.
- #196, first PR run (52052929082, 9.5 min to `ci-ok`, 50 s waiting for runners): `backend` 5.1 min (verify 4.0
  instead of 5.3, Sonar 0.7), `container` 5.1 min, but `planning-constraints-rest` 6.5 min: it held the provider,
  the weights and 15 of the 23 rules (116 of 153 mutations; PIT: 43 s build, 83 s coverage of all tests, 230 s
  mutants on 4 threads). The planning rules are therefore split in three: C/K/L/M/P (37 mutations), R/S (57), and
  the rest (T* rules, provider, weights: 59). Every shard pays about 2.5 min before its first mutant (start,
  build, coverage), so a shard below 4 min needs at most about 60 mutations of the rules.
  `exams-constraints-rest` (75 mutations) took 4.2 min, so the teacher rules of the exams (T*, 38) have a shard
  of their own as well (`exams-constraints-t`); the rest keeps ExamStreams, the provider and the weights (37).
- #196, second PR run (52054616137, 7.3 min to `ci-ok`): every mutation shard below 4 min, so `backend` is the
  critical path at 6.7 min (start 0.6, verify 5.1, Sonar 0.9). In verify, `app` waits 0.5 min for `api` and
  `render`, compiles for 0.8 and its tests for 0.8 min, and tests for 2.8 min. The compilations are slow because the
  tests of `auth` pull and start a Keycloak container (04:08:43 to 04:10:13) and those of `export` run at the same
  time on the four cores. The solver tests finished 70 s before the Quarkus tests, so `ReSolveTest` (11 s, without
  Quarkus) ran next to them as well, until run 52083901760: under that load its first 3 s solve stopped short of
  its best, the second solve moved 3 of 30 classes (at most 1 allowed), so it runs serially again.
- #196, before and after (time from creating the run to the end of `ci-ok`, from `gh run view <id> --json jobs`):

  | Run | Commit | To `ci-ok` | `backend` | `container` | Last shard ends | First job waited |
  | --- | --- | --- | --- | --- | --- | --- |
  | 51942415707 (before, #194) | 8f7d7cb | 7.3 min | 6.7 min | 5.3 min | 5.7 min (`planning-constraints`) | 7 s |
  | 52052929082 | 2846260 | 9.5 min | 5.1 min | 5.1 min | 6.5 min (`planning-constraints-rest`) | 50 s |
  | 52054616137 | ed4a43b | 7.3 min | 6.7 min | 6.1 min | 3.9 min (`exams-service`) | 8 s |
  | 52056316996 | 69fd688 | 14.1 min | 5.0 min | 6.3 min | 4.4 min, started 4 min late | 3 min |
  | 52058432357 | 76107ba | 13.6 min | 5.2 min | 4.8 min | 4.7 min (`others`), started 4 min late | 2.9 min |
  | 52067881480 | 686fa1a | 10.7 min | 4.7 min | 5.9 min | 3.9 min, started 4 min late | 1.5 min |
  | 52069234909 | c208523 | 13.5 min (failed) | 5.4 min, started 5 min late | 5.5 min, started 4.4 min late | 12.3 min after the start of the run | 8 s |
  | 52075161446 | 7c96ab3 | 7.1 min | 5.9 min (verify 4.5, Sonar 0.9) | 6.5 min | 5.1 min (`planning-service`) | 6 s |
  | 52076967120 | d71dcc5 | 10.1 min | 4.9 min (verify 3.6, Sonar 0.8) | 5.3 min | 9.6 min after the start of the run (`exams-constraints`, started 6 min late) | 1.6 min |
  | 52079100106 | 45f24e4 | 6.9 min | 5.3 min (verify 4.1, Sonar 0.8) | 4.4 min | 6.3 min after the start of the run (`exams-constraints-t`, started 3.5 min late) | 23 s |
  | 52080737139 | 66b1572 | 6.8 min | 5.2 min (verify 3.8, Sonar 0.9) | 6.2 min | 5.1 min (`planning-service`), 6.1 min after the start of the run | 6 s |
  | 52082389629 | b313e59 | 12.0 min | 4.5 min, started 1.7 min late | 5.5 min | 11.4 min after the start of the run (`datasets-rest`, started 6.8 min late) | 7 s |
  | 52086099146 | 122cd00 | 7.4 min | 6.1 min (verify 4.7, Sonar 0.9) | 5.1 min | 4.7 min (`planning-constraints-rest`), 6.8 min after the start of the run | 49 s |
  | 52087967423 | 814bf9a | 6.9 min | 3.9 min (`backend-services` 2.3 min beside it) | 6.2 min | 4.5 min (`planning-rest`, started 1.2 min late), 5.7 min after the start of the run | 6 s |
  | 52090164035 | 27551ce | 6.5 min | 4.4 min (`backend-services` 2.2 min beside it) | 5.6 min | 3.6 min (`exams-service`, started 1.2 min late), 4.9 min after the start of the run | 7 s |
  | 52175166254 | 8eb2b3b | - | 3.7 min (`backend-services` 1.8 min) | - | 5.2 min (`planning-service`, PIT 4.8: coverage pass 81 s, mutants 155 s) | - |
  | 52180409435 (after) | cde4633 | - | 4.5 min (`backend-services` 1.7 min) | 5.2 min | 4.4 min (`planning-service`; next `exams-service` 3.9 min, all 14 shards 2.6-4.4 min) | - |

  The goal of #196 is the time of each job of its own, not the total until `ci-ok` (the ticket was corrected: the
  total, the waiting for free runners and `container` belong to #280). Before, in 51942415707, `backend` took 6.7 min
  and the slowest shard (`planning-constraints`) 5.7 min. After, in 52180409435 (green, commit cde4633), `backend`
  took 4.5 min, `backend-services` 1.7 min and every one of the 14 mutation shards at most 4.4 min
  (`planning-service`), so each job is below 5 min. The columns "To `ci-ok`" and "First job waited" are left empty
  for the newest runs: in 52180409435 the shards started 38 to 64 min after the run was created because other
  workflows of the account held the runners, which says nothing about the jobs themselves.
  Over the older fourteen runs the median until `ci-ok` was 8.5 min, 6.9 min over the newest three of them.
  In 52090164035 `container` (5.6 min, #280) was the last job; without it `ci-ok` would have ended about 5.4 min
  after the run was created, because the last shards and `mutation` waited 1 min for a runner.
  In 52080737139 the runners came almost at once; the path was `container` (6.2 min, #280), then `planning-service`:
  PIT took 1.3 min for its coverage pass and 2.5 min for the 180 mutants, 112 of them and all 9 time-outs in
  `TimetableService`. PIT puts all mutants of a class into one unit, and one unit runs on one of the four threads,
  so three threads were idle while that class ran. Splitting it with `mutationUnitSize` does not help: on the
  same machine the mutants of this shard took 120 s with one unit per class, 143 s with units of 15 and 251 s with
  units of 4, because every unit starts a new PIT process that loads the 414 test classes, and the time-outs of
  `TimetableService.stop` stay in one unit. The results were the same in all three (102 of 180 caught), so the
  setting was left at its default. 52079100106 was the fastest so
  far, with little waiting for runners: `backend` ended 6.1 min after the start of the run (0.75 min until it had a
  runner, verify 4.1 of which `app` 3.8: compiling 0.9, the start of the surefire fork and of Quarkus 0.55, the
  tests 2.2, the serial Quarkus tests from 08:09:36 to 08:11:37 being the longest part), then `mutation` and
  `ci-ok` 0.75 min more. In 52076967120 every shard took
  2.3-4.1 min once it had a runner (`exams-constraints`: setup 0.4, compiling and the Quarkus build 0.5, the coverage
  pass of PIT over the unit tests 1.1, the mutants 1.3), but the last one got its runner only 4.3 min after `changes`
  had finished; `backend` (4.9 min) is now below 5 min on its own. What is left on the critical path: `container`
  (6.1-6.3 min on its own, ticket #280, which counts on #196 for the rest), and waiting for runners: a server change
  starts 22 jobs, the free plan runs 20 at a time for the whole account, so when other pull requests run as well the
  shards start up to 4 min late and the `mutation` and `ci-ok` jobs wait another 0.5-2 min each. In 52056316996
  `backend` took 5.0 min: start 0.4, verify 3.8 (`app` tests 2.3, of which the serial Quarkus tests are the rest
  once the solver tests run beside them), Sonar 0.7. The coverage counts the same: the JaCoCo totals of 52056316996
  equal those of `main` at the merge base (run 52051137485, commit 858b6da): `app` 4922 lines, 2045 branches, 233
  classes; `export` 224 lines, 70 branches, 14 classes; `auth` 259, 101, 11; `render` 110, 50, 1.
- #196, the order of the first jobs: in 52058432357 the run waited 2.9 min before `changes` started, although the
  five short jobs without `needs` (`frontend`, `security`, `docs`, `thesis`, `tools`) got runners from 11 s on, one
  after the other as runners came free; `changes`, which starts `backend`, `container` and the shards, got the sixth.
  The short jobs therefore wait for `changes` now (`needs: changes`); they still run for every change and `ci-ok`
  still waits for each of them. When runners are scarce, `changes` gets the first free one, and the short jobs
  compete with the long ones only after it, while those run for 4-5 min. A failed `changes` job leaves them
  skipped, which `ci-ok` rejects as before.
- #196, the Keycloak image: the tests of `timetable-auth` pulled `quay.io/keycloak/keycloak` during `verify`
  (RolesResourceTest 97 s in 52054616137), while `app` compiled on the same four cores. The `backend` job now
  (since then `backend-services`, see below) starts the pull in the background right after the checkout (the image name is read from `KeycloakResource`, so
  the two cannot differ), during the setup steps; Testcontainers then finds it locally. A failed pull changes
  nothing: the test pulls it itself, as before.
- #196, the client coverage: in 52075161446 `verify` took 4.5 min, 0.7 more than in 52056316996, while `npm run
  coverage` ran beside it on the same four cores (two client tests had already needed longer waits there). The
  `frontend` job, which takes about half a minute and ran `npm test` anyway, now runs the same tests as `npm run
  coverage` and uploads `coverage/lcov.info` as the artifact `client-coverage`. Before the analysis the `backend`
  job waits until that artifact exists (read through the API of the run, `actions: read`, at most 5 min) and
  downloads it to `frontend/coverage`, the path that `frontend/pom.xml` gives SonarQube. The analysis therefore
  reads the same report of the same tests. The Sonar analysis stays in `backend`: a job of its own would start
  only after `verify`, and then pay a runner, the checkout, Java and the upload and download of the reports before
  the same 0.7-0.9 min of analysis, so it would make the path to `ci-ok` longer, not shorter. If the `frontend` job
  ends without the artifact, the wait fails at once (it reads the conclusion of that job through the same API)
  instead of after its 5 minutes. (Since #388 the wait has a budget of 20 minutes and names a job that is still queued.)
- #196, the services in a job of their own: in 52086099146 the runners came at once and `backend` was the last job
  (6.1 min; verify 4.7, Sonar 0.9). In that verify `timetable-export` (ExportServiceTest 62 s) and `timetable-auth`
  (RolesResourceTest 85 s, with the Keycloak container) ran beside `timetable-app` on the same four cores:
  compiling `app` took 32 s and compiling its tests 34 s, and its tests 3.0 min. The job `backend-services` now
  verifies `timetable-api`, `timetable-render`, `timetable-requests`, `timetable-export` and `timetable-auth` (with the same coverage gate
  per module, and the Keycloak pull moved with them) and uploads their classes, test classes, surefire and JaCoCo
  reports as `backend-services-build`. `backend` verifies `timetable-api`, `timetable-render`, `timetable-requests` and `timetable-app`,
  then waits for that artifact and the client coverage (`tools/ci/wait-artifact.sh`, which fails at once when the
  other job ended without it) and runs the same Sonar analysis over all modules. Every module is still verified, by
  exactly one of the two jobs (api and render, which the others need, by both); `ci-ok` waits for both, and the
  `changes` job runs `backend-services` exactly when it runs `backend`. It costs one more runner per server change.
- #196, the time-outs of `planning-service`: in 52175166254 the shard took 5.2 min; 8 of its 180 mutants, in
  `TimetableService.stop`, `start` and `finish`, ended in a PIT time-out (4 s more than the test normally takes).
  PIT runs the mutants of one class one after the other, and each time-out restarts the test process, about 15 s
  each. `TimetableServiceTest` waited up to 30 s for the end of a run; it now waits the time limit plus 2 s, or 2 s
  after a stop (a run normally ends some 20 ms after either), so these mutants fail its assertion before the
  time-out. Locally the mutants of the shard took 107 s instead of 155 s in CI, with the same 103 of 180 caught
  (the 8 are now killed instead of timed out); only one time-out is left, in `DayLoad`. Splitting the shard would not
  have helped: the other classes already run on the other threads beside `TimetableService`.
- #196, the planning classes in two shards: in 52087967423 `container` (6.2 min, #280) was the last job, and after it
  `planning-rest` (247 mutants: PIT 82 s coverage pass, 113 s mutants), which ended 5.7 min after the run was
  created. `planning-capacity` now mutates `PartTimeCapacity`, `Feasibility`, `Substitutions` and `Moves` (123 of
  them) and `planning-rest` the other 124, with the same tests and the same 80 % over the sum of all shards.
- #280, the `container` job. Before (green runs on `main`, 28 Dec 2026: 52246533590, 52244780286, 52241690016):
  7.75, 8.0 and 8.0 min in all; setup 0.15, plugin pre-fetch 0.25, `verify` 2.75-2.95 (module build 0.85,
  `TimetableServiceIT` 1.85, of which 0.25 pulling Postgres, Keycloak and ryuk and 0.5 building the app image), the two
  trivy scans 0.75-0.85 one after the other, the stack up 1.25-1.45, `smoke.ps1 -Persist` 0.8-0.9, the monitoring
  profile up 0.7-0.75 and its smoke checks 0.8 (35 s of them a fixed wait for two scrapes). The monitoring steps
  (#311) came after #280 was written and add 1.5 min that #280's 4 minutes did not count.
  Now the first step starts in the background, with `tools/ci/background.sh`, what needs no Maven build: the client
  image (`docker compose build client`), `db`, `keycloak-db` and `keycloak` (`up -d --wait`), the monitoring images,
  the base image `eclipse-temurin:21-jre` and the trivy databases. The black-box tests then find Postgres, Keycloak
  and the base image already pulled. After `verify` both trivy scans (`tools/ci/trivy-libs.sh`, the same version
  0.77.0 as trivy-action and the same options: rootfs, vulnerabilities, HIGH and CRITICAL with a fix, exit code 1)
  run in the background while the stack starts; the stack only builds `server`, `export` and `auth` and starts them.
  Each background step writes its output and exit status under `$RUNNER_TEMP/background`; a later step waits for it
  and fails with its log when it failed or did not end within 900 s (`tools/ci/background.test.mjs`). Reusing the
  images of `TimetableServiceIT` for `server` and `export` was left out: they come from the same Dockerfile and
  files, so Docker's layer cache already makes their build in Compose a matter of seconds.
  New times, expected from the parts above: setup and plugin pre-fetch 0.4, `verify` about 2.5 (Postgres, Keycloak,
  ryuk and the base image already pulled), the stack up about 0.5-0.6 (only `server`, `export` and `auth` are built;
  the trivy scans, 0.75-0.85 before, run beside it), `-Persist` 0.8-0.9 and the monitoring steps about 1.3 (their
  images pulled), so about 5.5-5.8 min in all instead of 7.9; the target of #280 is a median of at most 6.5 min.
  Measured on #280's PR (minutes per step; the background start, the waits and the trivy result step take under
  a second each, since their work runs beside `verify` and the stack start):

  | Run | Setup | Plugins | `verify` | Stack up | `-Persist` | Monitoring up | Monitoring smoke | Stop | Job |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | 52246533590 (before, `main`) | 0.15 | 0.23 | 2.75 | 1.27 (+0.8 trivy before it) | 0.82 | 0.77 | 0.78 | 0.05 | 7.75 |
  | 52244780286 (before, `main`) | 0.15 | 0.27 | 2.97 | 1.37 (+0.67 trivy before it) | 0.9 | 0.68 | 0.83 | 0.05 | 7.98 |
  | 52241690016 (before, `main`) | 0.17 | 0.22 | 2.85 | 1.45 (+0.78 trivy before it) | 0.87 | 0.77 | 0.78 | 0.05 | 8.02 |
  | 52251120648 (after, PR) | 0.17 | 0.38 | 2.68 | 0.27 | 0.65 | 0.43 | 0.78 | 0.03 | 5.52 |
  | 52252433782 (after, PR) | 0.1 | 0.33 | 2.68 | 0.3 | 0.68 | 0.43 | 0.78 | 0.05 | 5.42 |
  | 52259391450 (after, PR) | 0.07 | 0.33 | 2.83 | 0.28 | 0.7 | 0.45 | 0.78 | 0.05 | 5.55 |
  | 52264785551 (after, PR; checkout 0.67 of the setup) | 0.72 | 0.28 | 2.67 | 0.28 | 0.65 | 0.43 | 0.78 | 0.05 | 5.93 |

  Median of the job: 7.98 min before, 5.52 min after over the first three PR runs and 5.53 over all four (target at most 6.5). The fixed part after
  `verify` (stack, `-Persist`, monitoring, about 3 min) keeps the job above 4 minutes; #432 moves the monitoring
  checks into a job of their own to reach 4 minutes and 5 minutes to `ci-ok`.
- #432, the monitoring checks in the job `monitoring`. Before (green runs on `main`, 28 Dec 2026; minutes):

  | Run | Setup | Plugins | `verify` | Stack up | `-Persist` | Monitoring up | Monitoring smoke | Stop | `container` | `backend` |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | 52340515650 | 0.12 | 0.52 | 3.47 | 0.38 | 0.87 | 0.48 | 0.8 | 0.18 | 6.92 | 4.92 |
  | 52338570509 | 0.1 | 0.55 | 3.87 | 0.4 | 0.88 | 0.48 | 0.8 | 0.18 | 7.32 | 6.08 |
  | 52338465675 | 0.14 | 0.37 | 3.13 | 0.38 | 0.77 | 0.5 | 0.78 | 0.2 | 6.38 | 4.88 |

  `verify` had grown since #280, so without the monitoring steps the job would still take 5.0 to 6.0 minutes. Inside
  it (run 52338465675) the modules took 1.6 min one after the other and `TimetableServiceIT` 1.5 min, of which 0.5
  were the old Docker builder making images that Compose builds in 3 s. Therefore three more changes, with every check
  kept: Maven builds the modules in parallel (`-T 1C`); the stack checks start when the three services are packaged,
  next to the black-box tests, which have a network and ports of their own (`tools/ci/background.sh until`, then
  `wait` for the result); and the test builds its images with `docker build`.
  After, the steps of both jobs run one after the other on a runner of an agent (4 cores, no images and no build
  cache; checkout and setup-java, about 0.2 min, come on top):

  | Job | Plugins | Build | Stack up | Checks | Rest of the black-box tests | Stop | Sum |
  | --- | --- | --- | --- | --- | --- | --- | --- |
  | `container` | 0.35 | 1.48 | 0.47 | 1.03 (`-Persist`) | 0.08 | 0.03 | 3.45 |
  | `monitoring` | 0.42 | 1.45 | 0.43 + 0.45 (profile) | 0.80 | – | 0.20 | 3.75 |

  In CI (PR #665; minutes):

  | Run | Job | Plugins | Build | Stack up | Checks | Rest of the black-box tests | Stop | Whole job |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | 52399748541 | `container` | 0.30 | 1.47 | 0.53 | 1.10 (`-Persist`) | 0 | 0.03 | 3.65 |
  | 52399748541 | `monitoring` | 0.32 | 1.18 | 0.28 + 0.45 (profile) | 0.88 | – | 0.18 | 3.52 |
  | 52403706803 | `container` | 0.53 | 1.68 | 0.63 | 1.23 (`-Persist`) | 0 | 0.05 | 4.35 |
  | 52403706803 | `monitoring` | 0.33 | 1.08 | 0.33 + 0.45 (profile) | 0.87 | – | 0.20 | 3.48 |
  | 52404639884 | `container` | 0.98 | 1.42 | 0.65 | 1.30 (`-Persist`) | 0 | 0.05 | 4.60 |
  | 52404639884 | `monitoring` | 0.42 | 1.43 | 0.37 + 0.47 (profile) | 0.85 | – | 0.20 | 3.93 |

  The median of `container` was 4.35 min, above the 4 minutes of #432. Compose asked for the health of a container every
  5 s, and `container` starts the chain Postgres, Keycloak, server, client twice, so it waited for answers that were
  long there; and `TimetableServiceIT` started its containers one after the other. Since then `compose.ci.yaml` asks
  every second while a container starts, and the test starts independent containers together.
  That alone was not enough: run 52405900781 took 4.23 (`container`: plugins 0.83, build 1.37, stack 0.48, `-Persist`
  1.22) and 4.27 (`monitoring`: plugins 0.53, build 1.75). Two causes were left, both work for the 4 cores at the same time:
  - the plugin step takes 10 s alone, but 50 s next to the unpacking of trivy's Java database; that download now starts after it;
  - Keycloak rebuilds itself at each start of a new container. With `-XX:TieredStopAtLevel=1` (`compose.ci.yaml` and
    `TimetableServiceIT`) its second start needs 25 instead of 58 s of processor time, and the one of the test 38
    instead of 77 (measured alone on an agent runner, 4 cores).

  Since these changes (CI, minutes):

  | Run | Job | Plugins | Build | Stack up | Checks | Rest of the black-box tests | Stop | Whole job |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | 52407748516 | `container` | 0.23 | 1.03 | 0.30 | 0.60 (`-Persist`) | 0.03 | 0.05 | 2.55 |
  | 52407748516 | `monitoring` | 0.65 | 1.47 | 0.32 + 0.45 (profile) | 0.85 | – | 0.20 | 4.08 |
  | 52410261098 | `container` | 0.52 | 1.62 | 0.47 | 0.92 (`-Persist`) | 0.12 | 0.05 | 3.83 |
  | 52410261098 | `monitoring` | 0.52 | 1.45 | 0.30 + 0.45 (profile) | 0.87 | – | 0.20 | 3.98 |
  | 52414682209 | `container` | 0.50 | 1.47 | 0.42 | 0.82 (`-Persist`) | 0.13 | 0.03 | 3.58 |
  | 52414682209 | `monitoring` | 0.33 | 1.15 | 0.32 + 0.45 (profile) | 0.80 | – | 0.20 | 4.27 |

  Medians of these three runs: `container` 3.58 min, `monitoring` 4.08. The last run of `monitoring` contains 0.68 min
  in which GitHub set up the machine. The same steps differ by half between two runs of the same code, so one run
  is not the time of a job.

  The mutation shards are now the longest part of a server change, not `backend`. The three runs on `main` above do not
  show it, because `main` leaves the shards out when the same files have passed (`tools/ci/reuse.mjs`). In the 17 green
  PR runs with shards among the last 60 green PR runs (28 Dec 2026, started 15:14 to 22:35 UTC), the slowest shard took longer
  than `backend` in 12. Medians: slowest shard 5.4, `backend` 5.0, `changes` 0.17, `mutation` 0.17, `ci-ok` 0.13. The
  chain through the shards has a median of 6.1 min, the one through `backend` 5.3, without the waiting for runners.
  In run 52399748541 it was 7.15 min, of which 3.2 were the plugin pre-fetch of one shard (0.2 in the median).
  Inside the slow shards of three runs, setup, plugins and build took about 1 min, the coverage of all tests 1.2 to 1.7
  and the planted faults 1.4 to 2.4.
- #580, nine shards instead of fourteen: small shards were joined, because each pays for the build and the coverage of all
  tests before its first planted fault. Read from the logs of eight green runs with 14 shards (52298394456, 52420449725,
  52420652569, 52420876062, 52421159576, 52424802430, 52425199337, 52426388824; 28 and 29 December 2026): the shards took
  59 to 62 min in all, of which the planted faults 20 to 22; the fixed cost of a shard had a median of 2.7 min (2.1 to 3.7),
  1.4 of them for the coverage. The split was made four times, each judged by the CI runs of the PR (job times without
  waiting, in seconds). The first three runs planted 1779 faults, as 52426388824 with 14 shards on the same server code; the
  fourth and 52441974045 planted 1784, on a newer `main`, as 52434513224 with 14 shards; the last 1794, on a still newer
  one, as 52442054182 with 14 shards:

  | Shard | 1: joined only (52430025666) | 2: `others` with 110 faults of datasets (52432490560) | 3 (52433817681) | 3 again (52436490184) | 4, as in `ci.yml` (52439160201, does not count) | 4 again (52441974045) | 4 again (52444858034) |
  | --- | --- | --- | --- | --- | --- | --- | --- |
  | `planning-service` | 312 | 287 | 297 | 298 | 332 | 323 | 283 |
  | `planning-rest` | 278 | 313 | 283 | 389 | 279 | 284 | 277 |
  | `planning-constraints` | 283 | 285 | 338 | 348 | cancelled after 807 | 226 | 306 |
  | `planning-constraints-rs` | 280 | 268 | 341 | 278 | 317 | 303 | 374 |
  | `planning-constraints-rest` | 350 | 280 | 342 | 298 | 361 | 291 | 291 |
  | `exams-constraints` | 317 | 369 | 269 | 353 | 290 | 364 | 259 |
  | `exams-rest` | 288 | 278 | 322 | 382 | 377 | 275 | 377 |
  | `datasets` | 368 | 305 | 274 | 249 | 314 | 256 | 411 |
  | `others` | 250 | 425 | 348 | 360 | 278 | 360 | 305 |
  | slowest finished shard | 368 | 425 | 348 | 389 | 377 | 364 | 411 |
  | average finished shard | 303 | 312 | 313 | 328 | 318 | 298 | 320 |
  | all shards, in minutes | 45.4 | 46.8 | 46.9 | 49.2 | not complete | 44.7 | 48.1 |
  | `backend` | 359 | 322 | 275 | 301 | 266 | 287 | 304 |

  The slowest shard may take 6.5 minutes (390 s), without the wait for a machine, in the median of the runs with the class
  lists now in `ci.yml`. A run in which a shard did not finish, or waited more than 60 s in the step "Build plugins from
  Maven Central", does not count. These are all the runs with the present lists:

  | Run | Slowest shard | Longest Maven Central step | Counts |
  | --- | --- | --- | --- |
  | 52439160201 | `exams-rest`, 377 s, of eight finished shards | 800 s | no: `planning-constraints` was cancelled, waiting for Maven Central |
  | 52441974045 | `exams-constraints`, 364 s | 25 s | yes: all nine shards and `mutation` are green |
  | 52444858034 | `datasets`, 411 s | 26 s | yes: all nine shards and `mutation` are green |

  So the median of the slowest shards is 387.5 s (364 and 411), just within the limit; two runs are few, and the second alone
  is above it. There `datasets` was hardly heavier than the average shard (190 s of planted faults for 119 s of coverage, weight
  1.6), but got the slowest machine measured so far. All shards together took 44.7 and 48.1 min, 14.6 and 11.2 less than the
  59.3 of run 52298394456.

  While the split was made, the limit was still 360 s, so the changes followed that number. The first two splits were above
  it, with 368 s (`datasets`), then 425 (`others`) and 369 (`exams-constraints`). The second was planned
  with one run in which `others` was fast by chance; the coverage alone took 70 to 110 s from machine to machine. The third
  comes from the medians of four runs with 14 shards. In seconds of planted faults: `others` 113, `planning-rest` 106, the
  two parts of datasets 142, the three of `exams-constraints` 163. So `planning-rest` takes the 38 faults of the teacher
  rules of the exams (T, 42 s), and `others` the 41 of `WeekRanges`, `ReferenceTables` and `GroupLabels`.

  The third kept to 360 s in its first run (348 s) and not in the second (`planning-rest` 389, `exams-rest` 382; median of the
  slowest shards 368.5). Seconds of planted faults divided by seconds of coverage do not depend on the machine: `exams-rest`
  had 1.8, `planning-rest` 1.7, `planning-constraints-rs` 1.4, `datasets` 1.1 to 1.4, the average shard 1.5. In the fourth
  split `datasets` therefore takes `ExamExplainer` and `ExamPlacements` from `exams-rest`, and `planning-constraints-rs` the
  rules TeacherP* and TeacherU* of the exams from `planning-rest`.

  Why 390 s and not 360: a shard takes the coverage times one plus its weight (the quotient above), and 63 to 104 s for the
  rest. The coverage took 75 to 110 s from machine to machine in the first five runs. With nine exactly equal shards (weight
  1.53) on machines drawn at random from the 44 shards measured in them, the slowest shard has a median of about 364 s, and
  only about a quarter of the runs stay within 360 s. No division into nine with these faults and tests keeps to 360 s
  reliably.

  At first the limit was the time of `backend` in the same run, but that measured the luck of `backend`: in 33 green PR
  runs with 14 shards (28 Dec 23:23 to 29 Dec 02:11 UTC) it took 248 to 633 s (median 328), the slowest shard 306 to 371
  (median 339). In the third run `backend` was faster than even the average shard, which no split into nine can beat.
- #1012, the job `frontend`: in the 23 newest green runs (52815011169 to 53071220645) it took 90 to 164 s (median 123), of
  which the client tests 58 to 108 s (median 78). Everything but the tests, their summary and the uploads took 29 to 54 s
  (median 43), so no change of the tests alone could keep the job below a minute for long.
  - The tests now run in `client-tests-1` to `client-tests-3`. `frontend` keeps the types, the linter and the build.
  - The tests of `LessonEditor` waited 250 ms of real time for nearly every preview, and one of `SearchPage` the 5 s of its
    time limit. They now use a delay of 20 ms and the clock of the test; a new test checks the delay itself.
  - On one machine with 4 cores all tests took 105 s before. As three parts they take 45, 24 and 36 s when Vitest divides
    the files by a hash, and 33, 33 and 38 s when they are divided by size (`frontend/vitest.config.ts`). The sum of the three
    coverage reports has the same covered lines and branches as one report of all tests.
  - Tried without success: two parts (58 and 43 s), four workers instead of three (no faster), and bundling Material UI
    for the tests (1 s).
- #1013, the job `ui-speed`: in seven green runs of 31 December and 1 January it took 145 to 154 s (median 153), of which the
  85 browser tests 118 to 122 s (median 119), one after another. Everything else took 23 to 34 s.
  - The two speed tests of Q005 still run alone. The other 83 now run side by side, and the new job `client-pages` takes half
    of them. On one machine with 4 cores the tests took 140 s before; now 49 s in `ui-speed` and 34 s in `client-pages`.
  - The medians of Q005 there stayed the same: 164 and 162 ms before, 159 and 162 ms after.
  - Not enough alone: all tests side by side in one job (81 s there, so about 100 s for the whole job in CI). Traces without
    pictures save a fifth of the tests' time; they stay, because they show why a test failed.
- #1014, the shard `datasets`: in the 16 newest green runs with shards (52775240072 to 53107529277) it took 324 to 533 s (median
  476), of which the coverage 149 s, the planted faults 226 s and everything else 101 s. All other shards had become slower
  too (medians 365 to 700 s), so moving classes between them could not help.
  - In about half of 28 stack samples of the test JVMs the JUnit listener of Quarkus was loading classes again, for every single
    test, although PIT leaves out all Quarkus tests. The property `prod.mode.tests=true` switches it off.
  - The command of the shard on one machine with 4 cores: 318 s before (coverage 123, faults 168), 204 s with the property
    (51 and 135), 188 s also with only the first compiler (`TieredStopAtLevel=1`) and the serial garbage collector, and with
    one pattern and one JSON mapper made once (54 and 99). Each time the same 369 faults had the same results: 329 detected.
  - Scaled to the medians of CI, phase by phase, this is about 300 s, below the budget of 330 s. That is an estimate; the
    timings of the pull request are the measurement.
  - Tried without success: `mutationUnitSize` 20, so that the 88 faults of one class do not stay on one core. It was slower,
    and two faults that no test notices ran into the time limit and counted as detected.
