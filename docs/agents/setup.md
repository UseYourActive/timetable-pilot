# One-time setup

1. **GitHub App** (Settings > Developer settings > GitHub Apps > New). Its name appears as the author of commits and PRs, so choose a neutral one. Webhook: off. Repository permissions, read and write: Actions, Commit statuses, Contents, Issues, Pull requests, Workflows. Read-only: Checks. Leave **Administration** off, so agents cannot change the protection of `main`. Install it on this repository only. The job token `GITHUB_TOKEN` gets no write right that OpenSSF Scorecard counts (statuses, checks, security-events, deployments, contents, packages, actions; #465, tested in `tools/github/workflows.test.mjs`): `pulse.yml`, `first-failure.yml`, `caches.yml`, the `store` job of `agent-eval.yml` and the release step of `release.yml` take a token of this App narrowed with `permission-<name>` inputs instead. Only `gate-guard.yml` still gives `statuses: write`, because only the owner may change it.
2. **Repository variables:** `AGENT_APP_ID`; later `AGENTS_ENABLED` = `true`. For SonarQube Cloud: `SONAR_ORGANIZATION`, `SONAR_PROJECT_KEY`.
3. **Actions secrets:** `AGENT_APP_PRIVATE_KEY` (the App's `.pem` text), `AGENT_PLAN_TOKEN` (long-lived token of the subscription plan), `AGENT_API_KEY` (backup; set a spending limit where you create it), `SONAR_TOKEN` (runs the analysis), `SONAR_READ_TOKEN` (for the agents and `sonar-tickets.yml`; see below).
4. **Dependabot secrets:** the first two secrets of step 3 again, with the same names. Dependabot runs cannot read Actions secrets.
5. **Labels, milestones, tickets, protection of `main`:** `node tools/github/bootstrap.mjs`.
6. **Pages:** Settings > Pages > Source: GitHub Actions.

## Read-only SonarQube token
SonarQube Cloud tokens carry the permissions of their user, so the read-only token needs its own user:

1. Create a second SonarQube Cloud account (for example a machine user) and add it to the organization.
2. In the project (Administration > Permissions) give it only **Browse** and **See Source Code**. No *Administer Issues*, *Administer Security Hotspots*, *Execute Analysis* or *Administer*; not a member of the group *Owners*.
3. As that user, create a token (My Account > Security) and save it as the Actions secret `SONAR_READ_TOKEN`.

Without the secret, the MCP server fails to start and the agents work as before; `sonar-tickets.yml` fails, which `unstick.yml` reports.

