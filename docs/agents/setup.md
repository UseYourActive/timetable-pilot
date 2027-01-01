# One-time setup

1. **GitHub App** (Settings > Developer settings > GitHub Apps > New). Its name appears as the author of commits and PRs, so choose a neutral one. Webhook: off. Repository permissions, read and write: Actions, Commit statuses, Contents, Issues, Pull requests, Workflows. Read-only: Checks. Leave **Administration** off, so agents cannot change the protection of `main`. Install it on this repository only. The job token `GITHUB_TOKEN` gets no write right that OpenSSF Scorecard counts (statuses, checks, security-events, deployments, contents, packages, actions; #465, tested in `tools/github/workflows.test.mjs`): `pulse.yml`, `caches.yml`, the `store` job of `agent-eval.yml` and the release step of `release.yml` take a token of this App narrowed with `permission-<name>` inputs instead. Only `gate-guard.yml` still gives `statuses: write`, because only the owner may change it.
2. **Repository variables:** `AGENT_APP_ID`; later `AGENTS_ENABLED` = `true`. For SonarQube Cloud: `SONAR_ORGANIZATION`, `SONAR_PROJECT_KEY`.
3. **Actions secrets:** `AGENT_APP_PRIVATE_KEY` (the App's `.pem` text), `AGENT_PLAN_TOKEN` (long-lived token of the subscription plan), `AGENT_API_KEY` (backup; set a spending limit where you create it), `SONAR_TOKEN` (runs the analysis), `SONAR_READ_TOKEN` (for the agents and `sonar-tickets.yml`; see below).
4. **Dependabot secrets:** the first two secrets of step 3 again, with the same names. Dependabot runs cannot read Actions secrets.
5. **Labels, milestones, tickets, protection of `main`:** `node tools/github/bootstrap.mjs`.
6. **Pages:** Settings > Pages > Source: GitHub Actions.

## Rights of the App token per workflow
Each step that creates a token of the App names the rights its script needs with `permission-<name>` inputs; without any, the token carries every right of the installation. Every token may also read the metadata of the repository. A missing right shows as HTTP 403 in the run: add that one input and change its row here. `tools/github/workflows.test.mjs` compares this table with the workflows and accepts no token with every right.

| Workflow | Step | Rights | Calls that need the write rights |
| --- | --- | --- | --- |
| `agent.yml` | `app` | contents: write, issues: read, pull-requests: read, workflows: write | contents: `git push` of the branch (`checkpoint.sh` with `push.sh`); workflows: `git push` of commits that change workflow files |
| `agent.yml` | `reader` | actions: read, checks: read, contents: read, issues: write, pull-requests: read | issues: only for the role `ticket-writer`, which creates and links tickets (`gh issue create`, `POST /issues/{n}/sub_issues`); every other role gets `read` |
| `agent.yml` | `last` | actions: write, contents: write, issues: write, pull-requests: write, statuses: write, workflows: write | actions: `POST /actions/workflows/orchestrator.yml/dispatches`; contents: `git push` of the branch, and for the run record `POST /git/trees`, `POST /git/commits`, `POST /git/refs`, `PUT /contents/{path}` on the data branch; issues: `POST /issues`, `PATCH /issues/{n}`, `POST /issues/{n}/comments`, `PATCH /issues/comments/{id}`, `POST` and `DELETE /issues/{n}/labels`; pull-requests: `POST /pulls`, `PATCH /pulls/{n}`, `POST /pulls/{n}/reviews`; statuses: `POST /statuses/{sha}` (the verdict of a reviewer); workflows: `git push` of commits that change workflow files |
| `agent-eval.yml` | `app` | contents: write | contents: `PUT /contents/{path}` on the data branch |
| `caches.yml` | `app` | actions: write, pull-requests: read | actions: `DELETE /actions/caches/{id}` |
| `ci-times.yml` | `app` | actions: read, contents: write, issues: write | contents: `PUT /contents/{path}` on the data branch; issues: `POST /issues`, `POST /labels` |
| `dependency-analysis.yml` | `app` | contents: write, issues: write, pull-requests: write, workflows: write | contents: `enablePullRequestAutoMerge` (GraphQL), `PUT /pulls/{n}/merge`; issues: `POST /issues`, `PATCH /issues/{n}`, `POST /issues/{n}/comments`; pull-requests: `enablePullRequestAutoMerge`, `PATCH /pulls/{n}` (closes a rejected update); workflows: `enablePullRequestAutoMerge` and `PUT /pulls/{n}/merge` for Dependabot PRs of `github-actions`, which change workflow files |
| `held-updates.yml` | `app` | issues: write | issues: `POST /issues/{n}/comments`, `PATCH /issues/{n}` (reopens), `POST /issues/{n}/labels`. The releases it reads are public |
| `orchestrator.yml` | `app` | actions: write, checks: read, contents: write, issues: write, pull-requests: write, statuses: read, workflows: write | actions: `POST /actions/workflows/{file}/dispatches` (`agent.yml`, `ticket-upkeep.yml`, `pulse.yml`); contents: `PUT /pulls/{n}/merge`, `POST /git/refs`, `POST /merges`, `DELETE /git/refs/heads/{branch}` (merge train), `PUT /contents/{path}` on the data branch; issues: `PATCH /issues/{n}`, `POST /issues/{n}/comments`, `POST` and `DELETE /issues/{n}/labels`, `POST` and `DELETE /issues/{n}/assignees`; pull-requests: `POST /pulls`, `PATCH /pulls/{n}`, `PUT /pulls/{n}/update-branch`; workflows: `PUT /pulls/{n}/merge`, `PUT /pulls/{n}/update-branch`, `POST /git/refs` and `POST /merges` over commits that change workflow files |
| `pulse.yml` | `app` | actions: write, contents: read | actions: `POST /actions/workflows/{file}/dispatches` |
| `release.yml` | `app` | contents: write, pull-requests: read | contents: `gh release create` |
| `repair.yml` | `first` | actions: read | – |
| `repair.yml` | `app` | actions: write, issues: write | actions: `POST /actions/workflows/{file}/dispatches`, `POST /actions/runs/{id}/cancel`; issues: `POST /issues`, `POST /issues/{n}/comments` |
| `scheduled-agents.yml` | `app` | actions: write, issues: read | actions: `gh workflow run agent.yml` |
| `sonar-tickets.yml` | `app` | issues: write | issues: `POST /issues`, `POST /labels` |
| `ticket-upkeep.yml` | `app` | actions: write, contents: read, issues: write | actions: `POST /actions/workflows/agent.yml/dispatches` (starts the ticket writer); issues: `POST /issues`, `PATCH /issues/{n}`, `POST /issues/{n}/sub_issues`, `POST /issues/{n}/dependencies/blocked_by` |
| `unreliable-tests.yml` | `app` | contents: write, issues: write | contents: `PUT /contents/{path}` on the data branch; issues: `POST /issues`, `POST /labels` |
| `unstick.yml` | `app` | actions: write, checks: read, contents: write, issues: write, pull-requests: write, statuses: read | actions: `POST /actions/workflows/dependency-analysis.yml/dispatches`, `POST /actions/runs/{id}/rerun-failed-jobs`; contents: `DELETE /git/refs/heads/{branch}`; issues: `POST /issues`, `PATCH /issues/{n}`, `POST /issues/{n}/comments`, `POST /issues/{n}/labels`; pull-requests: `PATCH /pulls/{n}` (closes) |

## Read-only SonarQube token
SonarQube Cloud tokens carry the permissions of their user, so the read-only token needs its own user:

1. Create a second SonarQube Cloud account (for example a machine user) and add it to the organization.
2. In the project (Administration > Permissions) give it only **Browse** and **See Source Code**. No *Administer Issues*, *Administer Security Hotspots*, *Execute Analysis* or *Administer*; not a member of the group *Owners*.
3. As that user, create a token (My Account > Security) and save it as the Actions secret `SONAR_READ_TOKEN`.

Without the secret, the MCP server fails to start and the agents work as before; `sonar-tickets.yml` fails, which `unstick.yml` reports.

