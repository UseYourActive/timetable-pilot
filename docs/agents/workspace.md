# The workspace of an agent

Each run starts on an empty Linux runner. Two commands save the agent from working out how to build, start and check the application. Both print one line when all is well, the failures with file and line otherwise, and write the full output to `.run/`.

| Command | What it does | Time |
| --- | --- | --- |
| `node tools/workspace/setup.mjs` | Installs the client packages when needed (see below), generates the client, builds both server modules (`-Pfast`, with `ArchitectureTest` so the test runner is fetched too), fetches the libraries of export and auth for the quick check, starts its own Postgres (`timetable-agent-db`, port 55432) and the server from a copy of the jar in `.run/app`, imports `data/ai-sit.json`, checks that the server answers and makes the read-only user of the [database tool](database-tool.md) | about 50 s with the caches |
| `node tools/workspace/setup.mjs --wait` | Waits for a setup started in the background and prints its line | |
| `node tools/workspace/setup.mjs --frontend` | Also starts the client dev server on port 5173 (the UI tester and the designer) | |
| `node tools/workspace/setup.mjs --stop` | Stops the server, the client and the database | |
| `node tools/workspace/check.mjs` | Runs only the checks of the files changed against `main` (commits, uncommitted and new files) and writes `.run/check.json`; exit 0 passed, 1 failed, 2 could not run | 2–50 s |
| `node tools/workspace/check.mjs --list` | Shows which checks it would run | |

**Client packages.** The setup runs `npm ci` when `frontend/node_modules` was not installed from the present `frontend/package-lock.json`: the folder is missing, the content of the lockfile changed, or an earlier installation failed or was interrupted. After a successful installation it writes the SHA-256 of the lockfile to `frontend/node_modules/.setup-lock` and compares it the next time. The quick check installs nothing, so run `node tools/workspace/setup.mjs` again after merging `main` into your branch; otherwise a new package is missing and the check fails as if your change were wrong.

`agent.yml` starts the setup in the background before the model, for every role that commits to a branch (`backend-developer`, `frontend-developer`, `solver-engineer`, `test-writer`, `debugger`, `improver`, `architect`, `docs-keeper`, `thesis-writer`, `release-manager`) and for three reviewers (`code-reviewer`, `ui-tester`, `designer`), so the build runs while the model reads the ticket. The prompt tells the agent to read its result with `--wait` (`buildPrompt` in `tools/orchestrator/run-result.mjs`). The quick check waits for a setup still running, because both build in `target/`. Maven and npm use the caches that CI fills (`setup-java` and `setup-node` with `cache`).

**Tokens.** The server checks bearer tokens (`docs/architecture/access.md`). The workspace has no Keycloak: the setup makes a key pair, starts the server trusting its public half (`QUARKUS_OIDC_PUBLIC_KEY`) and writes week-long tokens to `.run/staff-token` and `.run/admin-token`. Staff endpoints need one, for example `curl -H "Authorization: Bearer $(cat .run/staff-token)" http://localhost:8095/api/datasets`; published timetables and the time grid answer without it. The timetable tool (`docs/agents/timetable-tool.md`) reads `.run/staff-token` by itself.

When the server does not start, the setup says so and why, for example `setup failed after 31 s: the server did not start: it ended with 1. Last lines of .run/backend.log: ...` or `the server did not answer at http://localhost:8095/api/time-grid within 120 s`.

## Browser tests

`npm run e2e` in `frontend` opens the public search with real data in Chromium at 390 × 844 (`phone`) and 1400 × 900 (`desktop`) and checks it with every rule that axe has on by default, colour contrast included (`frontend/e2e/search.spec.ts`):

```bash
node tools/workspace/setup.mjs --frontend
cd frontend
npm run e2e:browser   # once: Chromium of the pinned Playwright version (a Linux machine without its libraries: npm run e2e:browser:deps)
npm run e2e
```

Before the tests, `frontend/e2e/global-setup.ts` looks for a published timetable. When there is none, it plans the sample for 5 s with `.run/staff-token` (or `E2E_STAFF_TOKEN`) and publishes the result; later runs reuse it. When the server or the client does not answer, it stops at once and names the address and the setup command. `E2E_BASE_URL` chooses another client than `http://localhost:5173`; the CI job `e2e` runs it so on the Compose stack, with a token of the development planner in `E2E_STAFF_TOKEN`. A violation of impact `serious` or `critical` fails the test, and so does one of the rules `landmark-one-main` and `region` whatever its impact (#813); any other is printed. A failed test leaves a trace and a screenshot in `frontend/test-results/`.

`frontend/e2e/exams.spec.ts` (`npm run e2e -- exams.spec.ts`) follows an exam session through the real server: staff import `data/synthetic/exam-session-regular.json` with the form, plan it for 10 s, move one exam with the keyboard (#870) and publish it at desktop width; then a visitor without a login reads it at 390 × 844 by date and by group, and axe checks the page. At the end the test cancels the schedule it published, so it can run again; the imported session and the cancelled schedule stay in the database.

`frontend/e2e/editing.spec.ts` (`npm run e2e -- editing.spec.ts`) changes a timetable by hand at desktop width, with the keyboard: staff move a class of a draft, read the rules that change, save, undo and pin it; then they save a move that breaks a hard rule, which needs the tick in the dialog. A new plan from this draft must keep the pinned classes. Every run plans a draft of its own for 5 s, and the published timetable stays as it was; the drafts stay in the database. axe checks the page with a held class.

`frontend/e2e/moved-class-server.spec.ts` (`npm run e2e -- moved-class-server.spec.ts`) publishes a corrected timetable through the API (#895): it plans a draft for 5 s, pins all its classes and publishes it, plans again from it, moves one class and publishes that. Then a visitor at 390 × 844 reads the moved class with its earlier place in one group and „Няма преместени занятия“ in another. The last timetable stays published for the other tests, in place of the one before.

`frontend/e2e/lesson-cancellation.spec.ts` (`npm run e2e -- lesson-cancellation.spec.ts`) marks a class of the published timetable as not held on a date: staff do it with the keyboard at 390 px, a visitor without a login reads „Отпада на …“ in that week only, and staff take it back. The record is withdrawn also when a step fails, because the tests share this timetable. axe checks both dialogs.

`frontend/e2e/teacher-commitments-server.spec.ts` (`npm run e2e -- teacher-commitments-server.spec.ts`) reads the commitments of a teacher at 390 × 844, turns „Не е заетост“ on and off and checks what the server stored (#900). The decision is put back also when a step fails. axe checks the page.

The workspace has no authentication service, so the login of the exam, the editing, the cancellation and the commitments test is faked: `loginAsStaff` in `frontend/e2e/staff.ts` answers only `/auth/login` and `/auth/refresh`, with the token of `.run/staff-token` (or `E2E_STAFF_TOKEN`), which the server checks as always. The tests fail when anything else than the server answers a call under `/api/`. Without a token they stop at once and name the setup command.

The server accepts changes only from a page at `http://localhost:5173` (`quarkus.http.cors.origins`): a dev server on another port gets 403 for the import and for every change by hand.

The other browser tests have their own commands: `npm run e2e:client` answers the calls itself and needs no server (Q005, CI jobs `ui-speed` and `client-pages`; the speed tests run first and alone, and `npm run e2e:client -- --no-deps --project=chromium this-week.spec.ts` runs one file without them), `npm run e2e:stack` walks the main path on the Compose stack.

## Which checks belong to which files

| Changed | Checks |
| --- | --- |
| Java in any server module (`timetable-render`, `-requests`, `-app`, `-export`, `-auth`, `-it`) | Spotless and compile with Error Prone and NullAway of that module and of the modules that compile against it (render: app and export; requests: app, export and auth; `timetable-it` with export, whose jar setup does not install); the class's own `<Name>Test` (or the changed test), `ArchitectureTest` of each module for production code, `AccessRulesTest` when a `boundary` class of the app changes, then the tests of the classes that use a changed class directly (they name it and share its package or import it), at most 25 test classes in all. Component tests (`@Tag("component")`) are only named in the result, as left to CI, and take none of the 25 places; a changed component test alone is formatted and compiled. Offline |
| Other files of a server module (migrations, resources) | Spotless and compile of that module and its users |
| `timetable-api/` | api, render, app and export installed, `AccessRulesTest`, then the client from the contract, the type check and all client tests |
| A `pom.xml` | The modules of that pom (all for the root pom), online |
| `frontend/` code | Type check, ESLint and `vitest related` for the changed files; ESLint checks the whole client when `eslint.config.js` or `package.json` changed |
| `tools/**/*.mjs` | `node --check` and the file's own `.test.mjs` |
| A file that a listing of the thesis copies (`include=`), `thesis/chapters/`, `tools/thesis/sections.mjs` | The test of the listings (`tools/thesis/thesis.test.mjs`), besides the other checks of the file: it names a listing whose file or text is gone, or that copies more than 60 lines |
| A migration (`db/migration/*.sql`), `thesis/chapters/` | The test of the schema in the thesis (`tools/thesis/schema.test.mjs`), besides the other checks of the file: the generated tables and diagrams of 4.1 equal the migrations, and every range such as „V1 до V20“ ends at the newest one |
| `openapi.yaml`, Java in `control` or `entity` of `planning` and `exams`, `thesis/chapters/` | The test of the numbers in the thesis (`tools/thesis/counts.test.mjs`), besides the other checks of the file: the paths and operations of the contract in 3.2 and 4.2, the files that depend on Timefold in 3.4.5 |
| `agents/playbooks/*.md`, `AGENTS.md` | The playbook test (`tools/docs/playbooks.test.mjs`) |
| `docs/lessons.md`, `docs/lessons/` | The test of the form of the lessons (`tools/docs/lessons.test.mjs`) |
| `*.sh` | `bash -n` |
| `.github/workflows/*.yml` (changed, new or removed) | Every test that may read a workflow: the files `tools/*/*.test.mjs` that contain `.github/workflows`, about 4 s together. Only `tools/ci/ci.test.mjs` is left to CI, because it tries shell scripts with real waits for 44 s; it reads no workflow, which a test checks, so a new case that reads one belongs into `tools/ci/ci-workflow.test.mjs`. Then actionlint, not for a removed file (skipped when Docker is missing) |
| `.nvmrc`, `frontend/Dockerfile`, `.github/workflows/*.yml` | The test of the Node version (`tools/github/node-version.test.mjs`): every `setup-node` step reads `.nvmrc`, and the client image has the same major version |
| Other docs, other files of the thesis, tickets | Nothing, no server build; CI checks them |

Setup builds only api, render, requests and app. For export and auth it fetches the libraries (`go-offline` of the Quarkus plugin, with the version of the root `pom.xml`), so their first check runs offline too; when that fails, the reason is in `.run/setup.log` and the setup goes on. When Maven offline still misses a library (`in offline mode ... has not been downloaded`, or in the words of the Quarkus build `either its POM could not be resolved`), the check runs that build once more online, which takes about 20 s longer. When the online run cannot fetch it either, the result is "could not run" (exit 2) with the name of the artifact; a real problem that it finds is a failure (exit 1).

Measured on 26 December 2026 with a one-line change and the server running: `RoomCatalog` in the app 36 s (5 test classes), `Lesson` in the app 42 s (20 test classes of its users), `HtmlRenderer` in render 49 s (render, app and export installed); a compile error in `timetable-auth` 7 s, a format error in `timetable-export` 4 s. When more tests of users exist than fit, the check name says `N tests of users left to CI`.

## The result and `done: true`
Every run writes `.run/check.json`: `state` (`passed`, `failed` or `unable`), the commit, the `tree` of the checked files as `git add -A` would commit them, the checks, the seconds and, unless passed, the `reason`. After the run `tools/orchestrator/finish.mjs` compares that tree with the tree of the last commit (`quickCheckDecision` in `tools/orchestrator/quick-check.mjs`). A build that says `done: true` counts as unfinished, with the reason as a comment on the ticket, when the check is missing, failed, or ran on other files than the last commit. When the check could not run at all (no network, a missing program, a library that cannot be fetched), it exits with 2, the work is handed in, and the reason goes onto the ticket and into the PR text; CI runs the checks.

The quick check is a fast first answer, not the gate: component tests, the coverage gate and the black-box tests still run in CI. The mapping is unit tested in `tools/workspace/workspace.test.mjs`, the decision in `tools/orchestrator/quick-check.test.mjs`.

## Time to the first change
`node tools/workspace/first-change.mjs [count]` lists recent builder runs that started a ticket, with the time from the job's start to the first commit on the ticket's PR, and their median.

| | Runs | Median |
| --- | --- | --- |
| Before (ticket 95) | [72](https://github.com/UseYourActive/timetable-pilot/actions/runs/51841630802) 59 s, [80](https://github.com/UseYourActive/timetable-pilot/actions/runs/51841640278) 123 s, [77](https://github.com/UseYourActive/timetable-pilot/actions/runs/51842564599) 111 s, [106](https://github.com/UseYourActive/timetable-pilot/actions/runs/51843699123) 324 s, [93](https://github.com/UseYourActive/timetable-pilot/actions/runs/51845682610) 143 s | 123 s |
| After | Measured with the same script on the first five runs after the merge (the setup runs from `main`, so no run can use it before) | |
