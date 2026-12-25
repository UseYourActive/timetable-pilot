# One-time setup

1. **GitHub App** (Settings > Developer settings > GitHub Apps > New). Its name appears as the author of commits and PRs, so choose a neutral one. Webhook: off. Repository permissions, read and write: Actions, Commit statuses, Contents, Issues, Pull requests, Workflows. Read-only: Checks. Leave **Administration** off, so agents cannot change the protection of `main`. Install it on this repository only.
2. **Repository variables:** `AGENT_APP_ID`; later `AGENTS_ENABLED` = `true`. For SonarQube Cloud: `SONAR_ORGANIZATION`, `SONAR_PROJECT_KEY`.
3. **Actions secrets:** `AGENT_APP_PRIVATE_KEY` (the App's `.pem` text), `AGENT_PLAN_TOKEN` (long-lived token of the subscription plan), `AGENT_API_KEY` (backup; set a spending limit where you create it), `SONAR_TOKEN`.
4. **Dependabot secrets:** the first two secrets of step 3 again, with the same names. Dependabot runs cannot read Actions secrets.
5. **Labels, milestones, tickets, protection of `main`:** `node tools/github/bootstrap.mjs`.
6. **Pages:** Settings > Pages > Source: GitHub Actions.
