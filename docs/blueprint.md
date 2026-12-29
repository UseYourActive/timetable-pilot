# AI-friendly stack blueprint

Dec 12, 2026 · @Alex

This doc is the working blueprint for an AI-friendly Java and DevOps stack. It covers how services are written, tested, documented, deployed, observed and worked on by agents. It stays live during sessions and becomes the final reference once they end.

- Sections 1–7 hold the blueprint. Each item is a proposal until it appears in the Decisions log.
- The Decisions log records what was chosen, when, and why.
- Open questions and session notes hold raw notes from each session. They are moved into the blueprint sections once settled.

> **Project overrides.** The signed annotation (`annotation.md`) and the ADRs win over this blueprint: Java 21 (ADR 0006), Hibernate Panache (ADR 0007), CI as the test gate (ADR 0011), and no cloud, Kubernetes or paid environments.

## 1. Core principles

An AI-friendly stack keeps the context per task small and the feedback fast and deterministic. Every choice below serves one of those two goals.

1. **Explicit or generated, never hidden.** Compile-time codegen is the default. Runtime behaviour an agent has to guess at is not allowed.
2. **One way to do each thing.** One framework per service and one layout (BCE) everywhere.
3. **Rules are checks, not sentences.** Every rule that matters is enforced by a tool, in CI, for both people and agents.
4. **Contracts are the context.** OpenAPI and AsyncAPI specs are the source of truth, and code is generated from them.
5. **Tests define done.** A feature without its own unit tests is not finished.
6. **Every service stands alone.** It builds, tests and runs locally without any other service.
7. **Best tool per layer, fewest systems overall.** Add a system only when the default can't do the job.
8. **Agents have full access everywhere except Prod.** In Prod they read through read-only accounts and change things only through pull requests.
9. **Measure it.** Track tokens, pass rate and rework, not impressions.

## 2. Language, runtime and build

No language is fixed. Each service uses the newest LTS of its language and every feature up to it. It drops to an older LTS only when a library it needs hasn't migrated yet, and an ADR records why.

| Concern | Rule | As of Dec 2026 |
| --- | --- | --- |
| Language version | Newest LTS by default; the previous LTS only when a required library is blocked | Java 25 LTS (Java 21 LTS as fallback) |
| Java framework | Quarkus by default; Spring Boot only when a library or client requires it | Newest Quarkus LTS: 3.40 LTS today; move to the first Quarkus 4 LTS once it ships and the needed extensions support it |
| Build | Maven always, through the wrapper (`./mvnw`), with one parent POM and BOMs. The wrapper pins the Maven distribution with `distributionSha512Sum` in `.mvn/wrapper/maven-wrapper.properties` and refuses a download that does not match (#88). On a Maven update, take the new value from `<distributionUrl>.sha512` on Maven Central, compare it with the `.sha512` on downloads.apache.org (or archive.apache.org) and with `sha512sum` of the zip. The `distributionSha256Sum` line from #72 is validated too, so refresh it with `sha256sum` of the zip (Maven Central publishes no `.sha256`). Dependabot is not known to refresh it, so its update PR fails CI ("Failed to validate Maven distribution SHA-512") until the value is changed by hand; `tools/ci/maven-wrapper.test.mjs` also fails when the line is missing | Maven |
| Other languages | Same rules: newest LTS runtime, one framework, one build tool, the same `scripts/` contract (section 11) | Decided per service |
| Injection and DTOs | Constructor injection, records for DTOs; Lombok and MapStruct within the guardrails below | — |
| Contracts | OpenAPI for REST, AsyncAPI for events; interfaces and DTOs generated, never hand-edited | — |

**Codegen guardrails.** Generate everything that can be derived from a contract or schema, and make generator mistakes fail the build.

- **OpenAPI / AsyncAPI:** interfaces and DTOs generated into `target/`, never committed or edited.
- **jOOQ / Quarkus Data:** query classes and repositories generated at compile time from the Flyway-migrated schema.
- **MapStruct:** `unmappedTargetPolicy = ERROR` and the framework's component model, so a missed field breaks the build.
- **Lombok:** limited to `@Builder`, `@Getter`, `@RequiredArgsConstructor` and `@Slf4j`. No `@Data`, `@EqualsAndHashCode` or `@ToString` on JPA entities.
- **`lombok.config`:** `lombok.addLombokGeneratedAnnotation = true`, so coverage tools skip generated code.
- **Hooks:** the java-engineering plugin's PreToolUse hooks enforce these guardrails instead of the old Lombok and MapStruct ban.

**Module layout.** Each service is a Maven multi-module project. Unit tests live next to the code they test. Slower test levels get their own modules, so they can be run, skipped and owned separately.

```
invoicing/                 parent POM: BOMs, plugin config, test profiles
├── invoicing-api/         OpenAPI and AsyncAPI specs; generates interfaces and DTOs into a jar
├── invoicing-app/         the service: BCE components, unit and @QuarkusTest component tests
├── invoicing-it/          black-box integration and contract tests against the built image
├── invoicing-e2e/         end-to-end journeys and smoke checks, run against Int and E2E
└── invoicing-perf/        k6 scripts, run through Testcontainers
```

- `-app` depends on `-api`, and `-api` depends on nothing. Other services use the published `-api` jar or generate their own client from the spec.
- Tests that need the app running in-process (`@QuarkusTest`) must stay in `-app`. The test modules start the packaged image instead, so they test exactly what ships.

## 3. Code layout: Boundary-Control-Entity (BCE)

Each service splits into business components, one package per feature. Each component holds exactly three packages: boundary, control and entity. Every class has one obvious home, so agents never have to decide where it goes.

**Forms of the pattern**

- **Original ECB / EBC / BCE:** from Ivar Jacobson's use-case driven OOSE method (1992). Entities hold long-lived information, boundaries handle interaction with actors, and controls hold the use-case logic.
- **Adam Bien's Java form:** one package per business component, with BCE inside, applied to Jakarta EE and Quarkus. He argues the fixed vertical slices help LLMs generate production-ready Java.
- **Spec-driven BCE (`/sbce`):** requirements are written as EARS statements in the component's `package-info.java`. `@Requirement` annotations trace boundary methods back to them.
- **Outside Java:** the same split has been applied to static web front ends, with pages as boundary and content as entity.
- **BCE and hexagonal:** boundary matches the inbound adapters and entity the domain model. Control holds use-case logic and, by our convention, outbound integrations (database access, HTTP clients).

```
com.acme.invoicing/
├── billing/               business component
│   ├── boundary/          BillingResource (REST), PaymentEventsConsumer
│   ├── control/           InvoiceCalculator, InvoiceStore (jOOQ), TaxClient (HTTP)
│   └── entity/            Invoice, LineItem (records or JPA entities)
└── customers/
    ├── boundary/
    ├── control/
    └── entity/
```

&#91;embedded content: BCE dependency rules · two business components\]

Inside a component, calls run boundary → control → entity, and boundary may skip control for simple cases. Across components, control talks to control.

**Rules, enforced by ArchUnit**

- Boundary calls control or entity. Control calls entity. Never the reverse.
- An entity that needs something from above emits an event instead of calling.
- No boundary-to-boundary calls between components. Go through the other component's control.
- A component contains only `boundary`, `control` and `entity`. Shared code lives in a `commons` component or library.

## 4. Data, vectors and AI libraries

Postgres is the default store for both relational data and vectors. Anything else needs a measured reason and an ADR.

**Persistence:** Postgres with Flyway migrations. Queries go through jOOQ, generated from the migrated schema. *This project: Hibernate ORM with Panache instead, see ADR 0007.* Quarkus Data (compile-time Jakarta Data repositories in Quarkus 4) is acceptable for plain CRUD.

**Vector stores**

| Store | Use when | Trade-off |
| --- | --- | --- |
| pgvector | Default. Vectors sit beside relational data; up to a few million vectors | Same database, backups and read-only role; somewhat lower recall at very large scale |
| Qdrant | Vectors are the core workload, or filtering is heavy | Separate system to run; strong filtering and latency; one container to self-host |
| Amazon S3 Vectors | Large corpora on AWS that are queried occasionally | Cheapest to store (about $0.06 per GB-month); slower queries |
| Milvus | Billion-scale collections | Many moving parts (etcd, object storage, a message queue) |

Rule: code talks to an embedding-store interface (LangChain4j `EmbeddingStore`), so moving from pgvector to another store is a configuration change.

**AI libraries**

| Library | Use when |
| --- | --- |
| Quarkus LangChain4j extension | Default for Quarkus services: CDI-based `@RegisterAiService`, Dev UI prompt testing, native image |
| LangChain4j (plain) | Other Java runtimes; widest range of model providers and vector stores |
| Spring AI 2.x | Spring Boot 4 services only |
| Embabel (JVM) or Koog (Kotlin) | Evaluate for planned, multi-step agent workflows |

Quarkus 4 also ships an annotation-driven MCP server implementation, so a service can expose its own tools to agents without extra libraries.

## 5. Testing and definition of done

One command, `./scripts/test.ps1`, runs every test level a service owns. It wraps `./mvnw verify` across the service's modules (section 2): Surefire runs unit tests, Failsafe runs integration tests, and switches select the heavier levels.

| Level | Tools | Module | Runs | Command |
| --- | --- | --- | --- | --- |
| Static checks | Spotless, Error Prone + NullAway, ArchUnit (BCE rules) | All | Every build | `test.ps1 -Fast` |
| Unit | JUnit, AssertJ, Mockito only at boundaries | `-app` | Every build | `test.ps1 -Fast` |
| Component / API | `@QuarkusTest` + REST Assured | `-app` | Every PR | `test.ps1` |
| Integration | Testcontainers: the built image plus Postgres, AWS Emulator and contract stubs | `-it` | Every PR | `test.ps1` |
| Contract | Pact, or OpenAPI-based checks in Microcks | `-it` | Every PR, Int | `test.ps1` |
| Mutation | PIT | `-app` | Every PR on changed code; nightly on everything | `test.ps1 -Mutation` |
| End to end | Playwright (UI) or REST Assured user journeys | `-e2e` | Int, E2E | `test.ps1 -E2E -Env int` |
| Performance | k6, run through Testcontainers | `-perf` | Int, nightly | `test.ps1 -Perf` |
| Smoke | A handful of API checks | `-e2e` | After every deploy | `smoke.ps1 -Env <env>` |

**Additional test types**

| Type | Tools | Where | Runs |
| --- | --- | --- | --- |
| Dependency and image scanning | Trivy, OWASP Dependency-Check; a CycloneDX SBOM per build | CI | Every build |
| Static security analysis | Semgrep, SpotBugs + FindSecBugs | All modules | Every PR |
| Dynamic security scan | OWASP ZAP against the running API | `-e2e` | Int, nightly |
| API compatibility | `openapi-diff` against the last released spec; fails on a breaking change | `-api` | Every PR |
| Migration | Flyway run on a copy of the previous release's schema with anonymised data | `-it` | Every PR that touches migrations |
| Property-based | jqwik 1.9.x (held, ADR 0011): state a rule, let the tool generate inputs to break it | `-app` | Every build |
| Resilience | Toxiproxy (latency, dropped connections) in tests; Chaos Mesh (pod kills, network cuts) in Int | `-it`, Int | Every PR; weekly in Int |
| Infrastructure and config | `tofu test`, `helm unittest`, Kyverno CLI tests, `promtool test rules` | `infra/`, `deploy/` | Every PR that touches them |
| LLM evals | Golden question set with scorers, plus a prompt-injection suite | `-it` (tag `evals`) | When prompts, models or retrieval change; nightly |
| Stress, soak and spike | k6 scenarios | `-perf` | Int, weekly |
| Synthetic monitoring | Scripted user journeys (Grafana Synthetic Monitoring) | `-e2e` | Prod, every few minutes |
| Backup restore drill | Restore the latest database snapshot into a scratch namespace, then run smoke checks | `scripts/db.ps1 restore-drill` | Monthly |
| Visual regression and accessibility | Playwright screenshots + axe | `-e2e`; here `frontend/e2e/` (`npm run e2e`, `npm run e2e:stack`), without stored screenshots | UI services, every PR |
| Fuzzing | Jazzer | `-app` | Parsers of untrusted input, nightly |

`test.ps1` gains the switches `-Security`, `-Chaos` and `-Evals` for the levels that don't run on every build.

**Definition of done.** A feature is finished only when all of these hold:

- [ ] Unit tests for every new or changed class in `control` and `entity`, in the same PR, in the `-app` module
- [ ] At least one component test per new or changed `boundary` endpoint
- [ ] Each acceptance criterion in the spec maps to a named test
- [ ] Line and branch coverage of new and changed code at 90% or more (JaCoCo; generated code excluded)
- [ ] Mutation score of new and changed `control` code at 80% or more (PIT)
- [ ] No new high or critical findings from the security scans
- [ ] No breaking API change without a new major version
- [ ] LLM eval scores at or above the last release, if prompts, models or retrieval changed
- [ ] `./scripts/test.ps1` green locally and in CI
- [ ] Spec, ADRs and diagrams updated if behaviour or structure changed

**Coverage and mutation.** Coverage measures how much code ran during the tests. Mutation testing plants small deliberate bugs in the code and checks that some test fails; a bug that survives means a test runs that code without really checking it. Both floors start high and only ratchet up, because CI fails if either drops. A hard 100% is not the target: the last few percent tend to be tests written only to touch lines.

The CI gate, the verifier agent and an agent hook all check this list. An agent cannot move a ticket to review while any item is open.

## 6. Documents and diagrams

No single standard covers every document type, so each type gets one established format, kept as Markdown in the repo with a template in `docs/templates/`. arc42 is the umbrella structure, and the other formats slot into its sections.

| Document | Standard format | Location | Written when |
| --- | --- | --- | --- |
| ADR (architecture decision record) | MADR 4.0, full or minimal template | `docs/decisions/NNNN-title.md` | Any architecture or technology decision |
| QDR (quality decision record) | MADR 4.0 plus a six-part quality attribute scenario: source, stimulus, artifact, environment, response, response measure | `docs/quality/QNNN-title.md` | A quality target is set or traded off |
| Feature spec | EARS requirements plus Gherkin acceptance criteria | `docs/specs/<component>/` | Before implementation |
| API contract | OpenAPI (REST), AsyncAPI (events) | `api/` | Before implementation |
| Architecture overview | arc42, trimmed to the sections that apply | `docs/architecture/` | Per service, kept current |
| Runbook | Symptom, checks, fix, escalation | `docs/runbooks/` | One per alert |
| Postmortem | Blameless: timeline, impact, causes, actions | `docs/postmortems/` | After every incident |
| Changelog | Keep a Changelog, fed by Conventional Commits | `CHANGELOG.md` | Every release |

"QDR" is our own name, not an industry standard. Defining it as MADR plus a quality scenario keeps it consistent with ADRs and with arc42 section 10.

**Diagrams**

| Need | Tool | Why |
| --- | --- | --- |
| System, container and deployment architecture (C4) | LikeC4 (`.c4` files) | One model, many views; its MCP server lets agents query the model |
| Sequences, states and small flows inside docs | Mermaid | Renders directly in GitHub and GitLab Markdown |
| Business processes | BPMN 2.0 (`.bpmn`, edited in bpmn.io or Camunda Modeler) | Standard notation that both business and engineering read |

Diagrams are source files in the repo. CI renders them, and any PR that changes structure or a process updates them.

**Repository templates.** Every service repo ships these, copied from the golden-path template:

| Template | File | Purpose |
| --- | --- | --- |
| Pull request | `.github/pull_request_template.md` | Summary, linked ticket, spec and ADR links, the definition-of-done checklist, deployment notes |
| Issues | `.github/ISSUE_TEMPLATE/` (bug, feature, ADR proposal, incident) | Structured forms, so tickets arrive complete |
| Code owners | `.github/CODEOWNERS` | Who must review which paths |
| Security policy | `SECURITY.md` | How to report vulnerabilities (ISO/IEC 29147, CRA reporting) |
| Contributing | `CONTRIBUTING.md` | Branch naming, Conventional Commits, how to run the scripts |
| Changelog and releases | `CHANGELOG.md`, release-notes config | Generated from Conventional Commits |
| Documents | `docs/templates/` | ADR, QDR, spec, runbook, postmortem |
| Agent context | `AGENTS.md` | Short index for agents |

## 7. Environments and promotion

Four environments run in order: Test → Int → E2E → Prod. Kargo moves a version to the next environment once its gate passes, and Argo CD syncs each environment from Git.

&#91;embedded content: environments and promotion gates · Local to Prod\]

Agents have full access in every environment except Prod. Int is drawn dashed: it exists from the start, and stays only if it proves its worth.

| Environment | Purpose | Deployed by | Data |
| --- | --- | --- | --- |
| Local | Develop and debug | You or an agent, with `scripts/deploy-local.ps1` | Seed scripts |
| Test | AI playground; one preview namespace per PR | CI, automatically when a PR is opened or updated | Synthetic, reset nightly |
| Int | Stable place for full suites: contract, end-to-end, performance | CI and Kargo, automatically when a PR is merged to `main` | Synthetic, stable |
| E2E | Test users, demos and your own checks | The E2E deploy workflow, only for builds that passed Int | Realistic, anonymised |
| Prod | Customers | Only as the continuation of a successful E2E run, after manual approval | Real |

**Int is a trial.** Every project starts with Int. After the first few months, review it: keep it if some suites are too slow or flaky to run on every PR, or if Test changes too often for stable runs. Otherwise drop it and promote Test → E2E directly. In Kargo that is a change to the stage graph, not a rebuild.

**AWS accounts.** Three accounts: non-prod (Test and Int), E2E, and Prod. Each has its own EKS cluster, and all are built from the same OpenTofu modules. E2E runs prod-sized settings, so it is a true dress rehearsal, while its own account keeps test users and realistic data apart from both the AI playground and customers. Preview namespaces are deleted when their PR closes, and Test scales to zero outside working hours.

**Locally, for free.** A k3d cluster runs Argo CD, Kargo, the service, Postgres and a small Grafana stack. AWS APIs come from AWS Emulator: official, free, CC0-licensed, needs no AWS account, released 11 November 2026. It can't be used for IAM or security testing, so IAM policies are verified in Test on real AWS. LocalStack now needs an account and its free tier is non-commercial; Floci is the open-source fallback.

**Pipelines (GitHub Actions).** CI builds and tests, Kargo moves the same signed image between environments, and Argo CD deploys it. Prod has exactly one way in: a successful E2E run, followed by a manual approval.

| Workflow | Runs on | Does |
| --- | --- | --- |
| `ci.yml` | Every push to a PR | Build, `test.ps1` at PR level, security scans, `openapi-diff`, SBOM; pushes an image tagged with the commit |
| `preview.yml` | PR opened or updated | Deploys that image to the PR's own namespace in Test and runs smoke checks; the namespace is deleted when the PR closes |
| `main.yml` | Merge to `main` | Builds the release image once, signs it with cosign, attaches the SBOM and creates Kargo freight; Kargo deploys it to Int and the full Int suites run |
| `deploy-e2e.yml` | Manual dispatch or a schedule | Promotes freight that passed Int to E2E, runs end-to-end journeys and smoke checks, then stops; the freight is now eligible for Prod |
| Prod promotion | Manual approval | An approver promotes that same freight to Prod in Kargo; prod smoke and synthetic checks run, and a failed verification rolls back |
| `codeql.yml` | PRs and weekly | CodeQL code scanning |
| `sonar.yml` | Merge to `main` | SonarQube analysis and quality gate |
| `infra.yml` | PRs and merges that touch `infra/` | `tofu plan` as a PR comment; `tofu apply` per environment on merge |
| Renovate | Schedule | Dependency update PRs, which go through the same pipeline |

**Free-tier limits that shape this design**

- **Prod approval:** GitHub's required reviewers on environments work only in public repos unless you're on GitHub Enterprise. So the approval lives in Kargo: Prod is set to manual promotion and only approvers may promote. This works for private repos at no cost.
- **CodeQL:** free on public repos only; private repos need paid GitHub Code Security. Private repos fall back to Semgrep and SpotBugs, which already run in `ci.yml`.
- **SonarQube Community Build:** free and self-hosted, but on its own it analyses only the main branch, with no PR analysis. We add the community branch plugin (unofficial, unsupported by Sonar) for free PR analysis and PR comments, and pin the SonarQube version so an upgrade can't break it unnoticed.
- **Branch protection** (required checks and reviews before merge) is free on public repos but needs a paid plan for private ones.

## 8. Ops and observability

Every service emits OpenTelemetry. Grafana Alloy collects it, Prometheus scrapes metrics in each cluster, OpenObserve stores logs, traces and long-term metrics, and Grafana shows and alerts on them. CloudWatch covers only the AWS-managed resources the cluster can't see.

| Layer | Choice | Notes |
| --- | --- | --- |
| Infrastructure as code | OpenTofu (Terraform-compatible) | AWS accounts, EKS, RDS, SQS, IAM, CloudWatch alarms |
| App manifests | Helm chart per service, Kustomize overlays per environment | One chart, four overlays |
| GitOps | Argo CD | ApplicationSets; the pull-request generator creates preview namespaces in Test |
| Promotion | Kargo | Moves versions through Test → Int → E2E → Prod (section 7) |
| Secrets | External Secrets Operator + AWS Secrets Manager | No secrets in Git or prompts |
| Policy | Kyverno | Requires resource limits and signed images; blocks `:latest` |
| Supply chain | Quarkus container-image build, Trivy scan, cosign signing, Renovate updates | Runs in CI |
| Instrumentation | OpenTelemetry (Quarkus extension); Beyla (eBPF) for anything without an SDK | Traces, metrics and logs share one trace ID |
| Collection | Grafana Alloy | One collector: logs and traces to OpenObserve, metrics to Prometheus |
| Metrics | Prometheus in each cluster | Short retention; drives alerts, autoscaling and Kargo checks; remote-writes to OpenObserve for long-term storage |
| Logs and traces | OpenObserve | Structured JSON logs with trace IDs; one store for both |
| Profiles | Pyroscope | Continuous profiling |
| Dashboards and alerts | Grafana and Alertmanager; OpenObserve's UI for log and trace search | Dashboards, rules and SLOs live in `deploy/alerts/` |
| AWS-managed resources | CloudWatch alarms (RDS, SQS, load balancers) | Routed to the same on-call channel as Grafana |
| Load testing | k6 | Nightly in Int |

**Alerts as code.** Every alert is a `PrometheusRule` or an OpenTofu CloudWatch alarm in the repo, and it links to a runbook in `docs/runbooks/`. An alert without a runbook fails review.

**Observability backend: OpenObserve.** It replaces Elasticsearch, Kibana, Loki, Tempo and Mimir. It stores logs, traces and long-term metrics as Parquet on S3, is queried with SQL (and PromQL for metrics), and ingests OpenTelemetry directly. Prometheus stays inside each cluster, because alerts, autoscaling and Kargo's checks are built around it, and Grafana stays as the dashboard UI. Everything is self-hosted, with one OpenObserve per AWS account; nothing is a paid managed service. The AGPL-3.0 core is free, and some features are enterprise-licensed.

**Infrastructure as code.** OpenTofu, the open-source (MPL) fork of Terraform maintained under the Linux Foundation. It uses the same HCL and providers, so Terraform modules, docs and agent skills carry over. Shared infrastructure lives in its own repo; each service's `infra/` folder uses the shared modules for its own resources.

```
platform-infra/
├── modules/          account baseline, VPC, EKS, RDS, SQS, IAM roles, CloudWatch alarms, Keycloak
├── live/
│   ├── org/          AWS Organizations, the three accounts, IAM Identity Center, guardrail policies
│   ├── nonprod/      Test and Int
│   ├── e2e/
│   └── prod/
└── tests/            tofu test suites
```

- **State:** an encrypted S3 bucket with locking in each account; never local state.
- **Flow:** `tofu plan` runs on every PR and is posted as a comment. Applies run on merge, environment by environment in promotion order, and Prod needs manual approval.
- **Checks:** `tofu fmt`, `tofu validate`, TFLint, Trivy config scan, `tofu test`, plus a nightly drift check (a plan that should show no changes).
- **Agents:** may run `plan` and `apply` in the non-prod and E2E accounts; only plan in Prod.
- **Boundary:** OpenTofu builds accounts, networks, clusters and managed services. Everything inside the cluster (Argo CD, Kargo, Alloy, Kyverno, External Secrets) is installed by Argo CD from Git.

**Identity and access.** Three different jobs need three tools. AWS IAM does not replace Keycloak in Prod: IAM controls access to AWS, and Keycloak controls access to our applications, so Prod uses both.

| Who | Needs access to | Tool |
| --- | --- | --- |
| Application users and service-to-service calls | Our APIs | Keycloak (OIDC and OAuth 2.0 tokens), validated by Quarkus OIDC |
| People (you and the team) | AWS accounts and consoles | AWS IAM Identity Center: one login across all three accounts, kept separate from Keycloak |
| Workloads and agents | AWS services (S3, SQS, Secrets Manager) | IAM roles through EKS Pod Identity; no long-lived access keys |

Keycloak runs once per account through the Keycloak Operator, backed by RDS Postgres. Realms, clients and roles are kept as code (keycloak-config-cli), so every environment's identity setup is reviewed like any other change. Amazon Cognito remains the managed fallback if running Keycloak becomes a burden.

**Locally, Keycloak stands in for IAM.** AWS Emulator doesn't enforce IAM, so Keycloak is the only identity layer in the local stack: services and developers authenticate against it exactly as they would in the cloud. IAM policies are first exercised in Test, on real AWS.

## 9. Agent access: read-only accounts and MCP servers

Read-only is enforced by the credential an MCP server connects with, never by the server alone. The reference Postgres MCP server was deprecated after its read-only mode was bypassed, so the database role is the wall that counts.

**Database role per environment** (created by `scripts/db.ps1 agent-role`; password from Secrets Manager):

```sql
CREATE ROLE agent_ro LOGIN PASSWORD :'agent_pw'
  NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
ALTER ROLE agent_ro SET default_transaction_read_only = on;
ALTER ROLE agent_ro SET statement_timeout = '15s';
GRANT CONNECT ON DATABASE app TO agent_ro;
GRANT USAGE ON SCHEMA app TO agent_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA app TO agent_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT SELECT ON TABLES TO agent_ro;
```

In Prod, `agent_ro` connects to a read replica and sees personal data only through masking views in an `agent` schema.

**MCP servers**

| System | MCP server | Access it gets |
| --- | --- | --- |
| Postgres | Postgres MCP Pro, restricted mode | `agent_ro` role |
| Grafana (Prometheus) | Official Grafana MCP server | Viewer service account |
| EKS / Kubernetes | AWS Labs EKS MCP server | Writes are off unless `--allow-write` is passed; read-only IAM role |
| CloudWatch | AWS Labs CloudWatch MCP server | Read-only IAM role |
| Argo CD | Official Argo CD MCP server (argoproj-labs) | Read-only project token |
| Architecture | LikeC4 MCP server | Read-only queries of the model |
| Tickets and code | Jira and GitHub MCP servers | As today |

Logs, traces and long-term metrics in OpenObserve are reached through its built-in MCP endpoint where the edition provides it, otherwise through the community read-only server (`openobserve-community-mcp`). Agents use a viewer user in Prod and an editor user everywhere else.

**Write access by environment**

| Environment | Agents can |
| --- | --- |
| Local, Test, Int and E2E | Everything: create, change and delete resources and data, deploy, run migrations, `tofu apply` |
| Prod | Read only, through `agent_ro` on a replica and viewer accounts; changes go through pull requests |

In the non-prod environments the same MCP servers run with write credentials (an `agent_rw` database role, editor service accounts, the EKS MCP server with `--allow-write`). Prod profiles in `.mcp.json` only ever get read-only credentials.

**Guardrails for full access.** Every agent action is logged with the agent's identity. Int and E2E take nightly snapshots, so anything an agent breaks can be restored. IAM deny policies stop agents from changing their own permissions, disabling audit logs or deleting OpenTofu state. E2E is shared with test users, so destructive runs there are announced in advance.

All MCP config lives in the repo's `.mcp.json`, with one profile per environment. Agents load only the servers a task needs, because every connected server's tool definitions take up context.

## 10. Agent harness

Deferred: the harness isn't being built yet, and this section is the target design. Every ticket goes through the same phases. Each phase has one role, and a gate closes it. A human is needed only to merge the PR and to approve the step into Prod.

&#91;embedded content: agent harness · ticket to production and back\]

Failed checks and review rejections both loop back to Implement. Alerts from any environment go to the ops agent, which files a new ticket with evidence, and the loop starts again.

| Role | Does | Writes to | Reads |
| --- | --- | --- | --- |
| Orchestrator | Picks the ticket, runs the phases, enforces token and time budgets | Phase files, ticket status | Jira |
| Spec writer | EARS requirements, acceptance criteria, OpenAPI changes | `docs/specs/`, `api/` | ADRs, LikeC4 model |
| Planner | Task plan per BCE component; lists the tests to write first | Plan file | Specs, code |
| Implementer | Code and its unit tests | `src/` | Plan, specs |
| Verifier | Runs `scripts/test.ps1` and checks the definition of done | Nothing | Everything |
| Reviewer | Fresh-context review against spec, ADRs and BCE rules | Review comments | Diff, specs |
| Doc keeper | Updates ADRs, QDRs, diagrams and the changelog | `docs/` | Diff |
| Ops agent | Diagnoses alerts through read-only MCP servers and files a ticket | Tickets | Grafana, OpenObserve, CloudWatch, Argo CD, `agent_ro` |

- **Handoffs through files.** Each phase writes its output to the ticket's phase file. The next phase starts from that file, not from a shared chat history.
- **Metrics per ticket:** tokens used, first-pass CI success, and rework needed on the PR.
- **Lessons ledger:** reviewer and verifier findings feed it, and the planner reads it.
- **Headless overnight runs:** devcontainer with a pinned toolchain, network allowlist, short-lived scoped tokens, PR-only output (never push to main), and a hard budget per ticket.

## 11. Self-contained services and scripts

Every service builds, tests, runs and deploys on its own. It has its own database and its own stubs for the services it calls, and it exposes the same `scripts/` contract as every other service.

**Isolation rules**

- Own database or schema. No service reads another service's tables.
- Calls to other services go through their published OpenAPI or AsyncAPI contracts. Locally and in tests they are stubbed from those contracts (WireMock or Microcks).
- Events are tolerated when absent. The service starts and serves requests with every dependency down.
- No shared runtime libraries beyond the `commons` BOM: error handling, observability setup and test helpers.

**The `scripts/` contract.** Every service has these scripts with these names, so agents learn them once.

| Script | Does |
| --- | --- |
| `bootstrap.ps1` | Checks the toolchain (JDK, Maven, Docker, k3d, PowerShell 7) and creates `.env` from `.env.example` |
| `up.ps1` / `down.ps1` | Starts or stops local dependencies: Postgres, AWS Emulator, stubs, a small Grafana stack |
| `run.ps1` | Runs the service in dev mode against the local dependencies |
| `gen.ps1` | Runs all code generation (OpenAPI, AsyncAPI, jOOQ) |
| `test.ps1` | Runs the tests; switches `-Fast`, `-E2E`, `-Perf`, `-Mutation`, `-Env` |
| `db.ps1` | `migrate`, `reset`, `seed`, `agent-role` |
| `deploy-local.ps1` | Builds the image and deploys it to the local k3d cluster through Argo CD |
| `smoke.ps1 -Env <env>` | Runs smoke checks against any environment |
| `docs.ps1` | Validates ADR and QDR front matter and renders LikeC4, Mermaid and BPMN |
| `doctor.ps1` | Diagnoses a broken local setup |

Scripts are PowerShell 7 (`pwsh`), so one set runs on Windows, Linux and macOS. Each starts with `#!/usr/bin/env pwsh`, sets `$ErrorActionPreference = 'Stop'` and `Set-StrictMode -Version Latest`, and documents itself for `Get-Help`. Linux and macOS don't ship with `pwsh`, so the devcontainer and CI images install it. Scripts stay thin wrappers: the real logic lives in Maven, OpenTofu or Helm.

## 12. Golden-path template

The blueprint ships as a template repo plus a Maven archetype, so every new service starts with all of the above already wired in.

```
invoicing/                     a service repo created from the template
├── AGENTS.md                  rules and index for agents
├── SECURITY.md, CONTRIBUTING.md, CHANGELOG.md
├── renovate.json
├── pom.xml                    parent POM, BOMs, profiles: fast, full, e2e, perf, mutation
├── mvnw, .mvn/
├── .github/
│   ├── workflows/             ci, preview, main, deploy-e2e, codeql, sonar, infra
│   ├── ISSUE_TEMPLATE/        bug, feature, ADR proposal, incident
│   ├── pull_request_template.md
│   └── CODEOWNERS
├── invoicing-api/             openapi.yaml, asyncapi.yaml → generated interfaces and DTOs
├── invoicing-app/
│   ├── src/main/java/<pkg>/<component>/{boundary,control,entity}/
│   └── src/test/java/         unit + @QuarkusTest component tests, ArchUnit BCE rules
├── invoicing-it/              integration and contract tests against the built image
├── invoicing-e2e/             end-to-end journeys and smoke checks
├── invoicing-perf/            k6 scripts
├── scripts/                   *.ps1, the contract from section 11
├── docs/
│   ├── decisions/             ADRs (MADR 4.0)
│   ├── quality/               QDRs
│   ├── specs/                 EARS + Gherkin, per component
│   ├── architecture/          arc42 + model.c4 (LikeC4)
│   ├── processes/             *.bpmn
│   ├── runbooks/
│   └── templates/
├── deploy/
│   ├── helm/                  chart
│   ├── overlays/              test, int, e2e, prod
│   ├── kargo/                 Warehouse and Stages (Prod: manual promotion)
│   └── alerts/                PrometheusRules, dashboards, SLOs
├── infra/                     OpenTofu: RDS, SQS, IAM, CloudWatch alarms, agent roles
├── local/                     docker-compose.yml, k3d config, Keycloak realm, contract stubs
├── .devcontainer/             pinned toolchain, including pwsh
├── agents/                    skills, agents, hooks, settings
└── .mcp.json                  MCP servers, one profile per environment
```

- [ ] Parent POM with BOMs, the five test profiles and the -api, -app, -it, -e2e and -perf modules
- [ ] Codegen wired: OpenAPI, AsyncAPI, jOOQ, MapStruct, Lombok config
- [ ] Spotless, Error Prone + NullAway, ArchUnit BCE rules, JaCoCo diff gate, PIT
- [ ] Sample business component with boundary, control and entity, each with tests
- [ ] Testcontainers base test with Postgres and AWS Emulator
- [ ] `scripts/` contract, all ten scripts in PowerShell 7
- [ ] OpenTelemetry, JSON logging, health and metrics endpoints
- [ ] Helm chart, four overlays, Kargo Stages, Argo CD Application
- [ ] Alert rules and dashboard, each linked to a runbook
- [ ] OpenTofu module for the service's AWS resources and its `agent_ro` role
- [ ] Document templates: ADR, QDR, spec, runbook, postmortem
- [ ] LikeC4 model, a Mermaid sequence sample and a BPMN sample
- [ ] Devcontainer, agent skills and hooks, `.mcp.json`

**Pilot service: AI timetable generator.** The golden-path template is proven on the TU Varna timetable generator, built as a full-stack app: Quarkus + Timefold backend, React + Material UI frontend. It replaces the notification pilot and grows out of the existing timetable-generator project.

| Aspect | Pilot scope |
| --- | --- |
| Input | The university's perfokarta JSON (teachers, rows, memberships), as in `ai-sit.json` |
| Planning | Timefold solver with the university's rules; an AI model turns teachers' free-text notes into constraints |
| Settings | Editable prompt settings for the AI model; start and end dates for part-time study |
| Frontend | React + Material UI: view the generated timetable; search and filter by teacher, specialty, course and group |
| Exercises | Postgres + Flyway, Keycloak, LangChain4j, every test level, the full pipeline to Prod |

**Planning rules for the pilot.** Hours are academic hours of 45 minutes.

| Rule | Applies to | Detail |
| --- | --- | --- |
| Teaching window | Full-time | Classes between 7:15 and 20:00 on the fixed grid below; planned as one repeating week |
| Class length | Full-time, courses 1–3 | 2 academic hours (90 min) |
| Class length | Full-time, course 4 | 3 academic hours (135 min) |
| Class length | Maritime specialties, courses 3–4 | 3 academic hours (135 min); courses 1–2 stay at 2 |
| Maritime term | Maritime specialties | All classes finish by week 10; weeks 11–15 are ship practice |
| Daily break | Everyone | No class between 12:45 and 13:30; period 3 runs 11:15–12:45 and period 4 starts at 13:30 |
| Daily maximum | Students | At most 6 academic hours per day |
| Lecture mix | Students | No day with lectures only |
| Sport | Students | Always the last class of the day; source of sport classes still open, so the rule ships with a placeholder input |
| Part-time dates | Part-time | Planned between a start and an end date entered in the UI |
| Teacher notes | Everyone | An AI model turns free-text notes into constraints; its prompt is editable in the UI |
| Everything else | Everyone | From the perfokarta rows: rooms, groups, weeks, activity type, multimedia needs |

Maritime specialties (a configurable list): Корабоводене; Управление на транспорта и опазване чистотата на водните пътища; Корабостроене; Корабни машини и механизми. In the sample data the closest names are Корабоводене and Корабостроене и морска техника, so names are matched through that list, not hard-coded.

**Time grid (source of truth: the current official timetable).** Each academic hour is 45 minutes, followed by a 15-minute break. A 2-hour class fills one period; a 3-hour class spans into the next academic hour.

| Period | Time | Notes |
| --- | --- | --- |
| 1 | 7:15–9:00 |  |
| 2 | 9:15–11:00 |  |
| 3 | 11:15–12:45 | 90 minutes with no inner break |
| Lunch | 12:45–13:30 | Always free |
| 4 | 13:30–15:00 |  |
| 5 | 15:15–17:00 |  |
| 6 | 17:15–19:00 |  |
| 7 | 19:15–20:00 | One academic hour |

**Output format (as the committee reads it today).** One sheet per academic year, semester, course, stream, specialty and group. Days run down the side with two rows each, one per subgroup (а, б); lectures span both rows, labs sit in their subgroup's row. Lectures show subject, teacher and room; labs and seminars show subject and room. Biweekly classes are labelled odd or even week, with even weeks shaded grey. Elective course projects and optional subjects appear in their own cells, and notes sit under the grid. The React view and the HTML export both follow this layout.

## 13. Twelve-Factor compliance

Every service follows the twelve factors, plus three widely used additions: API first, telemetry, and authentication and authorization. The methodology was open-sourced in November 2024 and is now revised in the open, so this table is checked against the current text at each review.

| Factor | Rule | Where the blueprint does it |
| --- | --- | --- |
| I. Codebase | One codebase per app, many deploys | One repo per service; the same build goes Test → Int → E2E → Prod (sections 7, 12) |
| II. Dependencies | Declare and isolate them | Maven POM and BOMs; nothing assumed on the host; the container image carries the runtime (section 2) |
| III. Config | Store config in the environment | Quarkus reads environment variables; secrets arrive through External Secrets; no environment-specific values in Git (section 8) |
| IV. Backing services | Treat them as attached resources | Postgres, queues and LLM providers are URLs in config; AWS Emulator swaps in locally (section 7) |
| V. Build, release, run | Keep the stages strictly separate | CI builds one image; Kargo freight is the release; Argo CD runs it (sections 7, 8) |
| VI. Processes | Run as stateless processes | State lives in Postgres or other backing services, never on local disk or in memory between requests |
| VII. Port binding | Export services through a port | Quarkus serves HTTP itself; no external app server |
| VIII. Concurrency | Scale out with the process model | Horizontal Pod Autoscaler; virtual threads inside each process |
| IX. Disposability | Start fast, shut down gracefully | Leyden AOT or native image for fast start; graceful shutdown; liveness and readiness probes required by Kyverno |
| X. Dev/prod parity | Keep environments as alike as possible | Same image and Helm chart everywhere; k3d and AWS Emulator locally (section 7) |
| XI. Logs | Treat logs as event streams | JSON to stdout, collected by Alloy into OpenObserve (section 8) |
| XII. Admin processes | Run them as one-off processes | Flyway migrations run as a Kubernetes Job from the same image; `db.ps1` for local one-offs |
| API first | Design the contract before the code | OpenAPI and AsyncAPI in the `-api` module (section 2) |
| Telemetry | Emit metrics, traces and logs by design | OpenTelemetry in every service (section 8) |
| Authentication and authorization | Secure every endpoint by default | OIDC through Quarkus OIDC with Keycloak; IAM roles for AWS access (section 8) |

**Enforcement.** ArchUnit fails the build on file writes outside temp directories. Kyverno rejects pods without probes or resource limits. A config check fails when an `application.properties` file contains a URL, password or environment name.

## 14. Standards and compliance

ISO standards come in two kinds. Management-system standards certify the company, not each application, so services are built to produce the evidence an auditor asks for. Engineering standards apply to every service directly. EU regulations sit on top and are mandatory where they apply. This section is not legal advice; confirm scope with an auditor or lawyer before claiming conformance.

**Management systems (certify the company)**

| Standard | Covers | How services provide evidence |
| --- | --- | --- |
| ISO/IEC 27001:2022 with 27002 controls | Information security management | Least-privilege access, change through PRs, audit logs, security tests, ADRs as decision records |
| ISO/IEC 27017 and 27018 | Security in the cloud; personal data in public clouds | AWS account split, encryption at rest and in transit, PII masking views |
| ISO/IEC 27701:2025 | Privacy management; standalone since October 2025, so no longer requires 27001 first | Data inventory per service, deletion and export endpoints, masking, retention jobs |
| ISO/IEC 42001:2023 | AI management system | Model and prompt register, LLM evals, human oversight on AI decisions, AI risk entries |
| ISO 22301 | Business continuity | Monthly backup restore drill, runbooks, recovery targets in QDRs |
| ISO/IEC 20000-1 | IT service management | Incidents, postmortems, change and release through Kargo |

**Engineering standards (every service)**

| Standard | Covers | Where the blueprint applies it |
| --- | --- | --- |
| ISO/IEC 25010:2023 | Product quality model: nine characteristics | Every QDR names the characteristic it targets (section 6) |
| ISO/IEC/IEEE 29119 | Test processes, documentation and design techniques | Section 5; test design uses its techniques (equivalence partitions, boundary values, decision tables) |
| ISO/IEC/IEEE 12207 and 15288 | Software and system life cycle processes | Harness phases map to its technical processes (section 10) |
| ISO/IEC/IEEE 42010 | Architecture description | arc42 documents plus LikeC4 views and viewpoints |
| ISO/IEC 5338:2023 | AI system life cycle; extends 12207 for AI parts | Spec, eval and monitoring steps for every LLM feature |
| ISO/IEC 23894 | AI risk management guidance | AI risk register entries feeding 42001 |
| ISO/IEC 5230 and 18974 (OpenChain) | Open source licence compliance and security assurance; self-certifiable | CycloneDX SBOM, licence scan and CVE triage on every build |
| ISO/IEC 29147 and 30111 | Vulnerability disclosure and handling | `security.txt`, an intake address, a triage runbook |
| ISO/IEC 5055 | Automated source code quality measures | Static analysis rules in CI |
| ISO/IEC 40500 (WCAG) and EN 301 549 | Accessibility | axe checks for any UI |
| ISO 8601, 4217, 3166, 639 | Dates and times, currencies, countries, languages | Required formats in every OpenAPI contract; timestamps in UTC |

**EU regulations (Bulgaria is in the EU)**

| Regulation | What it asks of us | Status |
| --- | --- | --- |
| GDPR | Lawful processing, data subject rights, breach notification | Covered by the 27701 measures above |
| Cyber Resilience Act | Report actively exploited vulnerabilities and severe incidents; full product requirements later | Reporting applies since 11 Sep 2026; main obligations from 11 Dec 2027. Needs SBOMs, vulnerability handling and a declared support period |
| EU AI Act | Obligations scale with each AI system's risk class | Classify every AI feature in its spec; 42001 provides the evidence |
| NIS2 | Security duties for essential and important entities | Applies if a client or our company falls in scope |

**For now: follow, don't certify.** Services are built to these standards and keep the evidence (ADRs, QDRs, test reports, SBOMs, audit logs), but no paid certification is planned yet. When a client asks, ISO/IEC 27001 is the usual first certification, and 27701 and 42001 reuse most of its structure. The OpenChain standards can be self-certified at no cost. Each product's spec records whether it falls under the Cyber Resilience Act and which AI Act risk class its AI features have.

## 15. Decisions log

Each decision is one row, newest first. Larger ones also get an ADR.

| Date | Decision | Why | Section |
| --- | --- | --- | --- |
| 2026-12-12 | Pilot service: the AI timetable generator (full stack), replacing the notification service | Exercises the database, a queue and Keycloak; builds on an existing idea | 12 |
| 2026-12-12 | Mixed repos: the template and pilot public, real products private | Free CodeQL and branch protection where code can be open | 7 |
| 2026-12-12 | CI/CD: GitHub Actions with Kargo; PR → Test, merge → Int, E2E by its own workflow, Prod only after a successful E2E run and manual approval in Kargo | One path to Prod; approval works on free plans | 7 |
| 2026-12-12 | Static analysis: CodeQL (public repos), SonarQube Community Build with the community branch plugin for PR analysis, Semgrep and SpotBugs | Best free coverage for public and private repos | 7 |
| 2026-12-12 | Repository templates: PR, issues, CODEOWNERS, SECURITY, CONTRIBUTING, changelog, document templates | Consistent, complete work items | 6 |
| 2026-12-12 | Observability: Prometheus per cluster, OpenObserve for logs, traces and long-term metrics, Grafana for dashboards; all self-hosted | Fewest systems without losing Kubernetes-native alerting | 8 |
| 2026-12-12 | AWS logins (IAM Identity Center) kept separate from Keycloak; locally Keycloak stands in for IAM | Simple now; IAM isn't enforced locally | 8 |
| 2026-12-12 | Follow the ISO standards without paid certification for now; keep the evidence | Certification later is quick and cheap | 14 |
| 2026-12-12 | Golden path built through a small pilot service; agent harness deferred | Prove the template on real code first | 10, 12 |
| 2026-12-12 | OpenObserve replaces Elasticsearch and Kibana, and Loki, as the log store and search UI | Kibana is being decommissioned; one log store instead of two | 8 |
| 2026-12-12 | OpenTofu for infrastructure as code: shared modules repo, plan on PR, apply on merge | Terraform-compatible with an open-source licence | 8 |
| 2026-12-12 | Keycloak for application identity; IAM Identity Center for people on AWS; IAM roles for workloads and agents | Each tool does one job | 8 |
| 2026-12-12 | Quarkus follows the LTS rule: 3.40 LTS now, the first Quarkus 4 LTS later | Same rule as the language version | 2 |
| 2026-12-12 | E2E gets its own AWS account | Keeps test users and realistic data apart from Test and Prod | 7 |
| 2026-12-12 | Services follow the twelve factors plus API first, telemetry, and authentication and authorization | Portable, cloud-ready services | 13 |
| 2026-12-12 | Services are built to the ISO engineering standards and produce evidence for the ISO management systems and EU law | Certification-ready from the start | 14 |
| 2026-12-12 | Test suite extended: security, API compatibility, migrations, property-based, resilience, infrastructure, LLM evals, plus the situational types | Cover the risks unit and integration tests miss | 5 |
| 2026-12-12 | Scripts are PowerShell 7: one set for Windows, Linux and macOS | Runs everywhere from one source | 11 |
| 2026-12-12 | Each service has Maven modules `-api`, `-app`, `-it`, `-e2e`, `-perf` | Contract separate from code; test levels separate | 2 |
| 2026-12-12 | Aim for the highest useful coverage; floors of 90% coverage and 80% mutation score on new code, ratcheting up | High confidence without filler tests | 5 |
| 2026-12-12 | Int exists from the start and is reviewed after the first few months | See whether it earns its place | 7 |
| 2026-12-12 | Three AWS accounts: non-prod (Test, Int), E2E, and Prod | Customer data isolated at low cost | 7 |
| 2026-12-12 | Agents have full access in Local, Test, Int and E2E; read-only accounts and MCP servers in Prod | Lets agents investigate anywhere without risk | 9 |
| 2026-12-12 | Environments are Test → Int → E2E → Prod | Test is the AI playground; E2E is for test users | 7 |
| 2026-12-12 | AWS is the target; everything also runs locally for free | Cost is still unknown | 7 |
| 2026-12-12 | Every service is self-contained, with a standard `scripts/` folder | Services must work without each other | 11 |
| 2026-12-12 | A feature is done only when its own unit tests exist | Tests define done | 5 |
| 2026-12-12 | Diagrams use LikeC4, Mermaid and BPMN | Readable by people and queryable by agents | 6 |
| 2026-12-12 | BCE is the code layout | Fixed placement suits agents | 3 |
| 2026-12-12 | Language not fixed: newest LTS per service; Quarkus default for Java; Maven always | Up-to-date features without lock-in | 2 |
| 2026-12-12 | Codegen is the default: Lombok and MapStruct allowed, with guardrails | Less boilerplate for agents; mapping errors caught at compile time | 2 |

## 16. Open questions and session notes

- [ ] Timetable pilot: where sport classes come from; exact maritime specialty names as they appear in the university's data

### Session 2026-12-12 (1)

- Started this doc as the living blueprint.
- Codegen became the default; Lombok and MapStruct allowed with guardrails.

### Session 2026-12-12 (2)

- Language left open (newest LTS); Quarkus and Maven confirmed; BCE adopted.
- Added testing and definition of done, document formats including QDRs, and diagram tools.
- Added environments (Test → Int → E2E → Prod), the ops stack, read-only agent access, self-contained services and the scripts contract.
- AWS is the target, with free local runs; Int kept, but optional.

### Session 2026-12-12 (3)

- Scripts moved to PowerShell 7 for Windows, Linux and macOS.
- Int kept from the start as a trial.
- AWS: a non-prod account for Test and Int, a Prod account; E2E placement recommended but not decided.
- Added the module layout (`-api`, `-app`, `-it`, `-e2e`, `-perf`) and proposed coverage and mutation floors.

### Session 2026-12-12 (4)

- Agreed the extra test types: security, LLM evals, infrastructure and config, resilience, property-based, API compatibility, migrations, and the situational ones.
- Added Twelve-Factor compliance (section 13) and standards and compliance (section 14).

### Session 2026-12-12 (5)

- Confirmed the 90% coverage and 80% mutation floors.
- Quarkus follows the LTS rule; E2E moved to its own AWS account.
- Added infrastructure as code (OpenTofu) and identity and access (Keycloak, IAM Identity Center, IAM roles) to section 8.

### Session 2026-12-12 (6)

- OpenObserve chosen for logs, replacing Elasticsearch, Kibana and Loki.

### Session 2026-12-12 (7)

- Agents get full access (write and delete included) in Local, Test, Int and E2E; Prod stays read-only.

### Session 2026-12-12 (8)

- The golden path will be built through a small pilot service; the agent harness is deferred.
- Identity: AWS accounts with IAM Identity Center, separate from Keycloak; Keycloak stands in for IAM locally.
- Standards followed without paid certification for now.
- Observability decided: Prometheus, OpenObserve and Grafana, all self-hosted.
- Added repository templates and the CI/CD pipelines (GitHub Actions, CodeQL, SonarQube, Kargo approval for Prod).

### Session 2026-12-12 (9)

- Pilot service: a notification service.
- Repos: the template and pilot public, real products private.
- SonarQube Community Build gets the community branch plugin for PR analysis.

* Pilot scope: fresh rebuild; email, SMS, Telegram and webhook; REST API plus SQS; multi-tenant.

## 17. Sources

Checked on 2026-12-12.

- BCE: [Adam Bien, BCE/ECB: Semantics over Bureaucracy](https://adambien.blog/roller/bce_ecb_semantics_over_bureaucracy) · [Adam Bien, BCE: Who May Call Whom](https://adambien.blog/roller/bce_who_may_call_whom) · [InfoQ podcast with Adam Bien on Quarkus and LLMs](https://infoq.com/podcasts/java-ee-quarkus-llm/) · [Entity-control-boundary (Wikipedia)](https://en.wikipedia.org/wiki/Entity-control-boundary)
- Quarkus and Java: [Quarkus 4.0 release](https://quarkus.io/blog/quarkus-4-0-released/) · [Quarkus 4 overview](https://quarkus.io/quarkus4/) · [Quarkus releases](https://quarkus.io/releases) · [Quarkus 3.40 LTS](https://byteiota.com/quarkus-3-40-lts-java-25-leyden-aot-signal/)
- Vectors: [Best vector databases (Mixpeek)](https://mixpeek.com/curated-lists/best-vector-databases.md) · [Vector databases in 2026 (EVAL #002)](https://buttondown.com/ultradune/archive/eval-002-vector-databases-in-2026-qdrant-vs)
- AI libraries: [Spring AI vs LangChain4j vs Google ADK](https://www.beri.net/article/spring-ai-vs-langchain4j-vs-google-adk-java-agent-framework-2026) · [Java AI: the stack nobody is talking about](https://pub.towardsai.net/java-ai-the-stack-nobody-is-talking-about-c2c8412195d9)
- Documents: [MADR](https://adr.github.io/madr) · [arc42 section 10, quality requirements](https://docs.arc42.org/section-10/) · [Specifying quality requirements (arc42)](https://quality.arc42.org/articles/specify-quality-requirements) · [LikeC4](https://github.com/likec4/likec4)
- Local AWS: [AWS Emulator overview](https://ai-tldr.dev/releases/aws-emulator/) · [AWS Emulator limits (AWS guide)](https://docs.aws.amazon.com/emulator/latest/userguide/security.html#security-dont-test) · [LocalStack pricing changes](https://blog.localstack.cloud/2026-upcoming-pricing-changes/) · [Floci](https://github.com/floci-io/floci)
- GitOps and observability: [Kargo](https://kargo.io/) · [Kargo on EKS](https://builder.aws.com/content/3DEuaC0VOnDij2o7iiguh5WgG2o/kargo-on-eks-a-deep-dive-into-gitops-continuous-promotion) · [Why Grafana Alloy](https://grafana.com/docs/alloy/v1.18/introduction/why-alloy/)
- MCP servers: [Grafana MCP server](https://github.com/grafana/mcp-grafana) · [Argo CD MCP server](https://github.com/argoproj-labs/mcp-for-argocd) · [AWS MCP servers](https://github.com/awslabs/mcp) · [EKS MCP server](https://pypi.org/project/awslabs.eks-mcp-server/) · [Postgres MCP Pro](https://github.com/crystaldba/postgres-mcp) · [Postgres MCP safety (Encore)](https://encore.dev/articles/postgres-mcp-server)

Added in session 4:

- Twelve-Factor: [Open-source announcement](https://www.12factor.net/blog/open-source-announcement) · [Twelve-Factor in 2026 (Encore)](https://encore.dev/articles/twelve-factor-app)
- ISO: [ISO/IEC 25010:2023](https://www.iso.org/standard/78176.html) · [ISO/IEC 5338:2023](https://www.iso.org/standard/81118.html) · [ISO/IEC 27701:2025 revision (DNV)](https://www.dnv.com/news/2025/iso-iec-27701-standard-update-release/) · [ISO/IEC 42001 and the EU AI Act (ISACA)](https://www.isaca.org/resources/news-and-trends/industry-news/2025/isoiec-42001-and-eu-ai-act-a-practical-pairing-for-ai-governance) · [ISO/IEC/IEEE 29119 series](https://committee.iso.org/sites/jtc1sc7/home/projects/flagship-standards/isoiecieee-29119-series.html) · [OpenChain ISO/IEC 18974](https://openchainproject.org/security-assurance)
- EU law: [Cyber Resilience Act reporting (European Commission)](https://commission.europa.eu/news-and-media/news/safer-and-more-secure-digital-products-2026-09-11_en)

Added in session 6: [Replacing the Grafana LGTM stack (OpenObserve)](https://openobserve.ai/blog/replacing-grafana-lgtm-stack/) · [Elasticsearch alternatives in 2026 (Coralogix)](https://coralogix.com/guides/elasticsearch-alternatives/)

Added in session 8: [CodeQL on private repositories (GitHub Docs)](https://docs.github.com/en/code-security/how-tos/scan-code-for-vulnerabilities/troubleshooting/troubleshooting-analysis-errors/cannot-enable-codeql-in-a-private-repository) · [Deployments and environments (GitHub Docs)](https://docs.github.com/actions/reference/deployments-and-environments) · [SonarQube Community Build branch analysis](https://docs.sonarsource.com/sonarqube-server/10.0/analyzing-source-code/branches/branch-analysis) · [OpenObserve MCP](https://openobserve.ai/docs/integration/ai/mcp/)
