---
status: accepted
date: 2026-12-28
decision-makers: Alex Orozov
---

# Harden-Runner records the connections of the release workflow

## Context and Problem Statement

The release workflow (`.github/workflows/release.yml`) holds the strongest rights of the repository: it pushes the
images to `ghcr.io`, signs them with an OIDC token (#333) and creates the release. Its actions are pinned by commit
and its rights are small, but nothing watched which addresses a job talked to. An attacked action could send the
job's token to a foreign address unnoticed (#334). Should `step-security/harden-runner` watch it, and should it block?

## Decision Drivers

* No secret and no OIDC token may reach a third party; the job token stays on GitHub.
* No paid plan and no extra GitHub App (#334, out of scope).
* A release must not fail because of the watch: it runs rarely and nobody is there to repair it at once.
* The list of addresses has to be known before anything is blocked.

## Considered Options

* Keep and block (`egress-policy: block` with an `allowed-endpoints` list)
* Keep and record (`egress-policy: audit`)
* Remove

## Decision Outcome

Chosen option: **keep and record.** Both jobs of `release.yml` start with
`step-security/harden-runner@2729a7c62761011636927c1fdd6ae297c79cf96c # v2.24.1` and `egress-policy: audit`, and
no other input. `tools/github/workflows.test.mjs` keeps it that way: pinned, first step, audit only, and none of the
inputs that would hand StepSecurity a key or an OIDC token (`api-key`, `policy`, `use-policy-store`,
`secure-registry`, a `token` of our own).

Reasons:

* **No secret reaches its maker, so it may stay.** Read in the source of v2.24.1 (`src/setup.ts`,
  `src/install-agent.ts`, `src/configs.ts`) and of its agent v0.18.2 (`step-security/agent`, `apiclient.go`):
  the job token (`token` input, default `github.token`) is used only as the header of the download of the agent
  from `github.com/step-security/agent/releases`. An OIDC token is requested only with `policy` or
  `secure-registry`, which we do not set, so the `id-token: write` of the image job is not used by it.
* **It is free here.** The repository is public and the jobs run on GitHub-hosted `ubuntu-latest`: that is the
  Community tier, free without a subscription (README of the action, "Features and Pricing Tiers"). A paid plan
  is needed only for private repositories, self-hosted runners and the Enterprise features we do not use.
* **Blocking now would risk the release.** When this was decided the image job had never run (every release run
  until then ended after the version job, "No version yet" or already released), so there was no recorded baseline. The Docker Hub and
  GitHub download hosts sit behind CDNs whose names change; a wrong allowlist stops a release while the servers
  keep the old one. Audit mode still blocks the domains of StepSecurity's global block list.
* **The trial was started by hand and could not be.** The agents' token may not dispatch workflows
  (`gh workflow run release.yml` answered HTTP 403, "Resource not accessible by integration"), so the addresses
  below were first taken from the steps and from the logs of runs 51942816208, 51971976403 and 52240281537 (version
  job only; their logs name only `github.com`). The first real release corrected them (#429, "Recorded in release
  runs").

**2026-12-29, block mode (#430): not decided yet, audit stays.** The decision needs the records of two releases with an
`image` job, and there is one: run 52501735208 (release 0.1.0). In the other three runs of `release.yml` (52240281537,
51971976403, 51942816208) the `image` job was skipped. That one run also happened before #856, so no release has shown
yet that Maven asks Maven Central only. Look again after the next release whose `image` job ran: add its run to
"Recorded in release runs", name the hosts that are new in it, and then choose. Known for that choice, from the source of
the agent v0.18.2:

* Block mode needs no key: `allowed-endpoints` is a plain input and takes wildcards (`*.example.org:443`).
* It covers containers on Docker's default bridge: the same rules go into the chains `OUTPUT` and `DOCKER-USER`
  (`firewall.go`). That it lets a whole build through has not been tried.
* Some hosts are always allowed, without being on the list (`addImplicitEndpoints` in `agent.go`, and the line
  `fetched GitHub meta domains` in the log of the run): `github.com`, `*.github.com`, `*.githubapp.com`, `ghcr.io`,
  `*.actions.githubusercontent.com`, `productionresultssa*.blob.core.windows.net` and the two hosts of StepSecurity. So
  the changing names of GitHub's storage would not stop a release, but block mode would not stop data sent to a
  foreign repository on GitHub either.

### What it sends to StepSecurity

From the source named above, with `egress-policy: audit`:

| Sent to | What |
| --- | --- |
| `agent.api.stepsecurity.io` | at start: repository, run id, job name and a random correlation id (`/monitor`); reads the global block list and GitHub's own domains; at the end fetches the job summary |
| `prod.app-api.stepsecurity.io` | during the job: each DNS name with its IP address, each outbound connection (IP, port, domain, the name and SHA-256 of the program and its parent), and file events (type of file written and the program) |

Not sent: command lines, environment variables, file contents, the job token, an OIDC token. The records are shown
publicly at `app.stepsecurity.io` under the run, as for every public repository; they only name hosts and programs.

### Addresses the steps need

Compared with the record of run 52501735208 (#429). Every address was seen in that run unless the last column says
otherwise.

| Step | Addresses | Not seen in run 52501735208 |
| --- | --- | --- |
| Harden-Runner | `github.com` and its release download host (`release-assets.githubusercontent.com` / `objects.githubusercontent.com`) for the agent; `agent.api.stepsecurity.io`, `prod.app-api.stepsecurity.io` | `objects.githubusercontent.com` (GitHub now answers with `release-assets`); `agent.api.stepsecurity.io` is not in the list of connections because the agent does not list its own calls, but its log names it as `api_url`; the download of the agent happens before the recording starts |
| checkout, `gh release list` / `gh release create`, release notes | `github.com`, `api.github.com`, `uploads.github.com` (release assets) | |
| create-github-app-token (the narrow App token for `gh release create`, #465) | `api.github.com` | |
| actions/cache/restore, the cache of setup-qemu, the runner itself (log upload) | `results-receiver.actions.githubusercontent.com`, `*.blob.core.windows.net` (seen: `productionresultssa4`, `productionresultssa8`; the number changes) | |
| the machine of GitHub (no step of ours) | `hosted-compute-request-orchestrator-prod-eus-02.githubapp.com` (only resolved, no connection listed; `*.githubapp.com` is a domain of GitHub), `168.63.129.16:80` (no name; the fixed address of the Azure platform, called by the Python agent of the virtual machine) | |
| setup-java (Temurin 21 is in the runner's tool cache) | none expected; `api.adoptium.net` and `github.com` only on a cache miss | `api.adoptium.net`: only on a cache miss ("Resolved Java 21.0.13+2 from tool-cache") |
| `./mvnw ... package` | `repo.maven.apache.org` (wrapper and dependencies) | |
| `./mvnw ... package`, repositories that the POMs of dependencies declare | **none since #856**, see below. Until then, and in run 52501735208: `repo1.maven.org`, `s3.amazonaws.com` (repository `redshift`) and `maven.pkg.github.com` (all three in `flyway-parent` 12.0.0), `repo.gradle.org` (`flyway-parent`, `quarkus-bootstrap-*`), `repository.jboss.org` (`quarkus-http-parent`, `narayana-all`), `oss.sonatype.org` (`openapi-generator`, `jackson-bom`) | |
| docker/login-action, push, attestations stored in the registry, sbom reads, the check that everybody can pull, moving `latest` | `ghcr.io`, `pkg-containers.githubusercontent.com` | |
| setup-qemu (`tonistiigi/binfmt`), setup-buildx (`moby/buildkit`), base images `eclipse-temurin`, `node`, `nginx` | `registry-1.docker.io`, `auth.docker.io`, `production.cloudfront.docker.com`, `production.cloudflare.docker.com` | `production.cloudflare.docker.com`: Docker Hub answered with its other CDN, `production.cloudfront.docker.com`; either may come |
| setup-qemu, first pull by Docker 29 | `tuf-repo-cdn.sigstore.dev` (called by `dockerd`, which contains `moby/policy-helpers` and with it the trust roots of Sigstore for signed images) | |
| `npm ci` in `frontend/Dockerfile` | `registry.npmjs.org` | |
| attest-build-provenance (public Sigstore) | `run-actions-*.actions.githubusercontent.com` (seen: `run-actions-3-azure-eastus.actions.githubusercontent.com`) and `token.actions.githubusercontent.com` for the OIDC token; `fulcio.sigstore.dev`, `rekor.sigstore.dev`, `api.github.com` | |
| sbom-action (installs Syft, `SYFT_CHECK_FOR_APP_UPDATE=false`) | `raw.githubusercontent.com`, `github.com` and its release download host | |

Any other address in the recording of a release is a finding: it is compared with this table and either explained
here or reported as a security ticket.

**The build ignores the repositories that dependencies declare since #856.** The `./mvnw` step of `release.yml` has
`--ignore-transitive-repositories`, so Maven asks `repo.maven.apache.org` only; before, a file that Maven Central lacks
could have come from a repository we never chose into a signed image. If Maven (`java`) calls any of the six hosts
`repo1.maven.org`, `s3.amazonaws.com`, `maven.pkg.github.com`, `repo.gradle.org`, `repository.jboss.org` or
`oss.sonatype.org` in a release after 0.1.0, that is a finding, although run 52501735208 below lists them.

### Recorded in release runs

**Run [52501735208](https://github.com/UseYourActive/timetable-pilot/actions/runs/52501735208)**, 2026-12-29, release
0.1.0: the first run whose `image` job ran (`gh run view 52501735208 --json jobs`). Result: **no finding.** Every
address belongs to a step of the table above, so no security ticket was opened. The table was wrong in three
places: the repositories declared by dependencies, the second CDN of Docker Hub and the Sigstore call of Docker.

| Job | Program | Addresses |
| --- | --- | --- |
| version | `git-remote-http`, `gh`, `Runner.Worker` | `github.com`; `api.github.com`; `results-receiver.actions.githubusercontent.com` |
| version | the agent | `prod.app-api.stepsecurity.io` (resolved) |
| image | `git-remote-http`, `gh` | `github.com`; `api.github.com`, `uploads.github.com` |
| image | `Runner.Worker`, `node` (cache) | `results-receiver.actions.githubusercontent.com`, `productionresultssa8.blob.core.windows.net`, `productionresultssa4.blob.core.windows.net` (resolved) |
| image | `java` (Maven) | `repo.maven.apache.org`, `repo.gradle.org`, `repository.jboss.org`, `oss.sonatype.org`, `s3.amazonaws.com`, `maven.pkg.github.com`, `repo1.maven.org` (resolved; shown on the page as called by `java`) |
| image | `dockerd` | `ghcr.io`, `pkg-containers.githubusercontent.com`, `registry-1.docker.io`, `auth.docker.io`, `production.cloudfront.docker.com`, `tuf-repo-cdn.sigstore.dev` |
| image | `docker-buildx` | `auth.docker.io`, `ghcr.io`, `pkg-containers.githubusercontent.com` |
| image | `buildkitd` (in the BuildKit container) | `registry-1.docker.io`, `production.cloudfront.docker.com`, `ghcr.io` |
| image | `node`, `qemu-aarch64` (`npm ci` for amd64 and arm64, in the build) | `registry.npmjs.org` |
| image | `node` (attestations, App token, pull check) | `run-actions-3-azure-eastus.actions.githubusercontent.com`, `token.actions.githubusercontent.com`, `fulcio.sigstore.dev`, `rekor.sigstore.dev`, `api.github.com`, `ghcr.io` |
| image | `node`, `curl` (sbom-action) | `raw.githubusercontent.com`; `github.com`, `release-assets.githubusercontent.com` |
| image | `python3.14`, the machine | `168.63.129.16:80`; `hosted-compute-request-orchestrator-prod-eus-02.githubapp.com` (resolved) |
| image | the agent | `prod.app-api.stepsecurity.io` (resolved) |

How the record was read, from the most to the least complete:

1. **The log**: `gh run view 52501735208 --log`, lines `domain resolved:` and `endpoint called` that the post step of
   Harden-Runner prints. The list above comes from it. It names the program, and "resolved" above means that the
   log has the name but no connection to it.
2. **The page** `https://app.stepsecurity.io/github/UseYourActive/timetable-pilot/actions/runs/52501735208`, public. It
   adds the step of each address and shows no address that the log lacks, but leaves out the addresses of GitHub's
   own runner (`*.actions.githubusercontent.com`, `*.blob.core.windows.net`, `*.githubapp.com`), of Azure and of
   StepSecurity.
3. **The job summary** (`agent.api.stepsecurity.io`, `job-markdown-summary`): of no use here. For both jobs it says
   "No network connections were detected during this job run", although the log and the page list them.

Why the Maven hosts are no finding: the same `package` command with an empty local repository (2026-12-29, commit
327e4d56, `./mvnw -X -Dmaven.repo.local=<empty directory> ...`) opens connections to exactly the seven Maven hosts of
the record. Maven asks each repository that a POM of a dependency declares for its list of prefixes
(`/.meta/prefixes.txt`). All 1871 origin entries (`_remote.repositories`) of the downloaded files name Maven Central,
and `maven.pkg.github.com` answered HTTP 401, so it got no valid token. With `--ignore-transitive-repositories`
the same build succeeds and talks to `repo.maven.apache.org` only.

### Consequences

* Good: every release run links to a public record of its connections, which can be compared with the table above.
* Good: no key, no paid plan, no app; the steps after it are unchanged, so the release works as before.
* Bad: each job sends the names of the hosts it talks to and of its programs to a third party, and depends on
  `agent.api.stepsecurity.io` answering at start; if it does not, the action logs the error and the job goes on
  unwatched.
* Bad: recording alone does not stop an exfiltration; it only shows it afterwards.
* Neutral: the traffic of the BuildKit container and of QEMU is in the record (`buildkitd`, `node` and
  `qemu-aarch64` in run 52501735208), so it is no blind spot of the audit. Under QEMU the program is always
  `qemu-aarch64`, so for arm64 the record does not say which program inside the build made the call.
* Bad: the record starts with the agent and ends with its post step. What the runner does before (downloading the
  actions, and the agent itself) is missing, and so are the calls of the agent to `agent.api.stepsecurity.io`. A later
  allowlist cannot be built from the record alone.
* Bad: the job summary can say that there were no connections when there were; only the log and the page count.

### Confirmation

`node --test tools/github/workflows.test.mjs` ("every release job starts with Harden-Runner in audit mode ..." and
"every Maven command of a release ignores the repositories that dependencies declare", #856).
The first release was compared with the table and the table corrected (#429). When a second release shows no new
address, a follow-up may switch to `block` with that list (#430). If StepSecurity ever needs an
API key, an OIDC token or a paid plan for this, the action is removed.

## Pros and Cons of the Options

### Keep and block

* Good: an attacked action could not reach a foreign host.
* Bad: no recorded baseline yet; a missing CDN host stops the release.

### Keep and record

* Good: free, no secrets out, no risk to the release, the baseline builds up.
* Bad: shows an exfiltration only after it happened.

### Remove

* Good: no third party sees the hosts of the job.
* Bad: nothing watches the connections of the job with the strongest rights.

## More Information

* [Harden-Runner](https://github.com/step-security/harden-runner), v2.24.1, and its agent
  [step-security/agent](https://github.com/step-security/agent) v0.18.2.
* Out of scope until this trial is judged: the workflows of the agents (#334).
