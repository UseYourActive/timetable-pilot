---
date: 2026-12-29
---
# Code changes left other places of the thesis false (2026-12-29, found in the run records)

Of nine PRs that changed the application and the thesis, eight were rejected at the first thesis review, seven of them also for places in files they had not opened. No playbook told builders how to look for them, and the lesson of #533 did not stop #797. Three named an old range of migrations.
Ranking sections by their `sources` or by names from the diff was tried on these PRs and put only 4 of 9 missed sections among the first five.
The playbook alone did not help: of the next 25 such PRs 16 were rejected. Builders searched for the new thing, which the text cannot name yet, and five of six later rejections named sentences the examiner had missed before.
**Rule:** search `thesis/` also for the neighbours of what you add, as `agents/playbooks/thesis-after-a-change.md` says; the examiner names everything in the first review. `schema.test.mjs` and `counts.test.mjs` in `tools/thesis/` find old migration ranges and numbers.
