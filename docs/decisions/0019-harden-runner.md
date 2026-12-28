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
* **Blocking now would risk the release.** The image job has never run yet (every release run so far ended after
  the version job, "No version yet" or already released), so there is no recorded baseline. The Docker Hub and
  GitHub download hosts sit behind CDNs whose names change; a wrong allowlist stops a release while the servers
  keep the old one. Audit mode still blocks the domains of StepSecurity's global block list.
* **The trial was started by hand and could not be.** The agents' token may not dispatch workflows
  (`gh workflow run release.yml` answered HTTP 403, "Resource not accessible by integration"), so the addresses
  below are taken from the steps and from the logs of runs 51942816208, 51971976403 and 52240281537 (version job
  only; their logs name only `github.com`). The first real release fills in the recording.

### What it sends to StepSecurity

From the source named above, with `egress-policy: audit`:

| Sent to | What |
| --- | --- |
| `agent.api.stepsecurity.io` | at start: repository, run id, job name and a random correlation id (`/monitor`); reads the global block list and GitHub's own domains; at the end fetches the job summary |
| `prod.app-api.stepsecurity.io` | during the job: each DNS name with its IP address, each outbound connection (IP, port, domain, the name and SHA-256 of the program and its parent), and file events (type of file written and the program) |

Not sent: command lines, environment variables, file contents, the job token, an OIDC token. The records are shown
publicly at `app.stepsecurity.io` under the run, as for every public repository; they only name hosts and programs.

### Addresses the steps need

| Step | Addresses |
| --- | --- |
| Harden-Runner | `github.com` and its release download host (`release-assets.githubusercontent.com` / `objects.githubusercontent.com`) for the agent; `agent.api.stepsecurity.io`, `prod.app-api.stepsecurity.io` |
| checkout, `gh release list` / `gh release create`, release notes | `github.com`, `api.github.com`, `uploads.github.com` (release assets) |
| create-github-app-token (the narrow App token for `gh release create`, #465) | `api.github.com` |
| actions/cache/restore, the runner itself | `*.actions.githubusercontent.com`, `results-receiver.actions.githubusercontent.com`, `*.blob.core.windows.net` |
| setup-java (Temurin 21 is in the runner's tool cache) | none expected; `api.adoptium.net` and `github.com` only on a cache miss |
| `./mvnw ... package` | `repo.maven.apache.org` (wrapper and dependencies) |
| docker/login-action, push, attestations stored in the registry, sbom reads | `ghcr.io`, `pkg-containers.githubusercontent.com` |
| setup-qemu (`tonistiigi/binfmt`), setup-buildx (`moby/buildkit`), base images `eclipse-temurin`, `node`, `nginx` | `registry-1.docker.io`, `auth.docker.io`, `production.cloudflare.docker.com` |
| `npm ci` in `frontend/Dockerfile` | `registry.npmjs.org` |
| attest-build-provenance (public Sigstore) | `fulcio.sigstore.dev`, `rekor.sigstore.dev`, `api.github.com` |
| sbom-action (installs Syft, `SYFT_CHECK_FOR_APP_UPDATE=false`) | `raw.githubusercontent.com`, `github.com` and its release download host |

Any other address in the recording of a release is a finding: it is compared with this table and either explained
here or reported as a security ticket.

### Consequences

* Good: every release run links to a public record of its connections, which can be compared with the table above.
* Good: no key, no paid plan, no app; the steps after it are unchanged, so the release works as before.
* Bad: each job sends the names of the hosts it talks to and of its programs to a third party, and depends on
  `agent.api.stepsecurity.io` answering at start; if it does not, the action logs the error and the job goes on
  unwatched.
* Bad: recording alone does not stop an exfiltration; it only shows it afterwards.

### Confirmation

`node --test tools/github/workflows.test.mjs` ("every release job starts with Harden-Runner in audit mode ...").
After the first release with a new version, compare its recorded addresses with the table. When they match and a
second release shows no new one, a follow-up may switch to `block` with that list. If StepSecurity ever needs an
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
