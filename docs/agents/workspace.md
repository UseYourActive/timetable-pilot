# The workspace of an agent

Each run starts on an empty Linux runner. Two commands save the agent from working out how to build, start and check the application. Both print one line when all is well, the failures with file and line otherwise, and write the full output to `.run/`.

| Command | What it does | Time |
| --- | --- | --- |
| `node tools/workspace/setup.mjs` | Installs the client packages, generates the client, builds both server modules (`-Pfast`, with `ArchitectureTest` so the test runner is fetched too), starts its own Postgres (`timetable-agent-db`, port 55432) and the server from a copy of the jar in `.run/app`, imports `data/ai-sit.json` and checks that the server answers | about 50 s with the caches |
| `node tools/workspace/setup.mjs --wait` | Waits for a setup started in the background and prints its line | |
| `node tools/workspace/setup.mjs --frontend` | Also starts the client dev server on port 5173 (the UI tester) | |
| `node tools/workspace/setup.mjs --stop` | Stops the server, the client and the database | |
| `node tools/workspace/check.mjs` | Runs only the checks of the files changed against `main` (commits, uncommitted and new files) | 2–45 s |
| `node tools/workspace/check.mjs --list` | Shows which checks it would run | |

`agent.yml` starts the setup in the background before the model, for every builder and the UI tester, so the build runs while the model reads the ticket. The prompt tells the agent to read its result with `--wait` (`buildPrompt` in `tools/orchestrator/run-result.mjs`). The quick check waits for a setup still running, because both build in `target/`. Maven and npm use the caches that CI fills (`setup-java` and `setup-node` with `cache`).

**Tokens.** The server checks bearer tokens (`docs/architecture/access.md`). The workspace has no Keycloak: the setup makes a key pair, starts the server trusting its public half (`QUARKUS_OIDC_PUBLIC_KEY`) and writes week-long tokens to `.run/staff-token` and `.run/admin-token`. Staff endpoints need one, for example `curl -H "Authorization: Bearer $(cat .run/staff-token)" http://localhost:8095/api/datasets`; published timetables and the time grid answer without it. The timetable tool (`docs/agents/timetable-tool.md`) reads `.run/staff-token` by itself.

When the server does not start, the setup says so and why, for example `setup failed after 31 s: the server did not start: it ended with 1. Last lines of .run/backend.log: ...` or `the server did not answer at http://localhost:8095/api/time-grid within 120 s`.

## Which checks belong to which files

| Changed | Checks |
| --- | --- |
| `timetable-app/**/*.java` | Spotless, compile with Error Prone and NullAway, the class's own `<Name>Test` (or the changed test), and `ArchitectureTest` for production code; offline |
| Other files under `timetable-app/` (migrations, resources) | Spotless and compile |
| `timetable-api/` or a `pom.xml` | Both server modules, then the client from the contract, the type check and all client tests; online when a pom changed |
| `frontend/` code | Type check and `vitest related` for the changed files |
| `tools/**/*.mjs` | `node --check` and the file's own `.test.mjs` |
| `agents/playbooks/*.md`, `AGENTS.md` | The playbook test (`tools/docs/playbooks.test.mjs`) |
| `*.sh` | `bash -n` |
| `.github/workflows/*.yml` | actionlint (skipped when Docker is missing) |
| Docs, thesis text | Nothing; CI checks them |

The quick check is a fast first answer, not the gate: component tests, the coverage gate and the black-box tests still run in CI. The mapping is unit tested in `tools/workspace/workspace.test.mjs`.

## Time to the first change
`node tools/workspace/first-change.mjs [count]` lists recent builder runs that started a ticket, with the time from the job's start to the first commit on the ticket's PR, and their median.

| | Runs | Median |
| --- | --- | --- |
| Before (ticket 95) | [72](https://github.com/UseYourActive/timetable-pilot/actions/runs/51841630802) 59 s, [80](https://github.com/UseYourActive/timetable-pilot/actions/runs/51841640278) 123 s, [77](https://github.com/UseYourActive/timetable-pilot/actions/runs/51842564599) 111 s, [106](https://github.com/UseYourActive/timetable-pilot/actions/runs/51843699123) 324 s, [93](https://github.com/UseYourActive/timetable-pilot/actions/runs/51845682610) 143 s | 123 s |
| After | Measured with the same script on the first five runs after the merge (the setup runs from `main`, so no run can use it before) | |
