---
date: 2026-12-28
---
# The agents waited for machines, not for tokens (2026-12-28)

Only 5% of the plan was used although ten agents were allowed. 22 jobs of CI waited for a machine: a PR with only text took 16.5 minutes, its longest job one minute. Every approved PR was tested again alone, and one more machine per PR only watched for its first failure.
**Rule:** before adding agents, measure where the work waits. A job that only watches must not exist once per PR.
