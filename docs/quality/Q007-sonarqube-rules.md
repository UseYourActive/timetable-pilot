---
status: accepted
date: 2026-12-27
characteristic: Maintainability
---

# Own SonarQube quality gate and rules

| Part | Scenario |
| --- | --- |
| Source | A builder agent |
| Stimulus | Opens a pull request with new or changed code |
| Artifact | Server modules and client, analysed by SonarQube Cloud (`ci.yml`) |
| Environment | Pull request against `main` |
| Response | The quality gate "Timetable way" judges the new code with the profiles "Timetable way" for Java and TypeScript |
| Measure | Coverage of new code at least 85 %, duplication at most 2 %, grade A for security, reliability and maintainability, every hotspot reviewed; no finding of the rules below |

## Context

The project used the built-in gate "Sonar way" and the built-in profiles "Sonar way core". They do not
know what matters here: small constraint classes, tested planning rules and no dead code. Measured on
`main` on 27 December 2026: coverage 94.4 %, duplication 0.6 %, no bugs, 3 smells (`java:S1845` once,
`java:S8786` twice).

## Decision

The settings live in [`tools/quality/sonar-settings.json`](../../tools/quality/sonar-settings.json): only
what differs from the built-in ones, each with its reason and the number of findings today.
[`tools/quality/sonar-settings.mjs`](../../tools/quality/sonar-settings.mjs) compares them with
SonarQube and changes them only with `--apply`:

```
SONAR_TOKEN=... SONAR_ORGANIZATION=useyouractive SONAR_PROJECT_KEY=UseYourActive_timetable-pilot node tools/quality/sonar-settings.mjs [--apply]
```

Without `--apply` it prints one line per difference and changes nothing. With `--apply` it stops (exit 3)
and says why when the organization is not on a plan with own gates and profiles (open source, Team,
Enterprise) or the token may not administer them. It refuses settings with a limit lower than built in,
a rule without reason, or a rule with more than 20 findings today switched on without its `ticket`
(tests: `tools/quality/sonar-settings.test.mjs`, with answers recorded from SonarQube Cloud).

### Gate "Timetable way" (differences to "Sonar way")

| Condition on new code | Built in | Ours | Reason |
| --- | --- | --- | --- |
| Coverage | at least 80 % | at least 85 % | The whole code has 94.4 % and every planning rule has a ConstraintVerifier test |
| Duplicated lines | at most 3 % | at most 2 % | The whole code has 0.6 %; copied constraint code becomes a shared helper |

The other four conditions stay as built in. No limit is lower than before.

### Extra rules (profiles "Timetable way", parent "Sonar way core")

| Rule | Limit | On | Findings today | Reason |
| --- | --- | --- | --- | --- |
| `java:S2925` `Thread.sleep` in tests | | yes | 11 | Tests that sleep are slow and flaky; a termination or Awaitility says what they wait for |
| `java:S1133` deprecated code | | yes | 0 | No dead code: deprecated code is removed |
| `java:S1135` TODO tags | | yes | 0 | Unfinished work goes into a ticket or `docs/open-questions.md` |
| `java:S104` lines of a file | 750 | yes | 1 | Small classes; the longest file is the test `PlanningRulesTest` (896 lines with comments) |
| `typescript:S4204` the type `any` | | yes | 0 | The client is typed from the contract |
| `typescript:S1135` TODO tags | | yes | 0 | Unfinished work goes into a ticket |
| `typescript:S104` lines of a file | 1000 | yes | 0 | A page that grows splits into components |
| `typescript:S7764` `globalThis` instead of `window` | | yes | 0 | One way to reach the browser globals; works in the browser, in workers and in the tests on Node (repaired in #364) |

A rule that is off produces no findings, so the numbers were counted on the code of `main` (generated
`frontend/src/api/schema.d.ts` left out):

```
J=$(git ls-files '*.java'); T=$(git ls-files 'frontend/src/*.ts' 'frontend/src/*.tsx' | grep -v schema.d.ts)
grep -h 'Thread.sleep' $(echo "$J" | grep src/test) | wc -l          # S2925: 11
grep -h '@Deprecated' $J | wc -l; grep -h TODO $J | wc -l              # S1133, S1135: 0, 0
wc -l $J | awk '$1>750 && $2!="total"' | wc -l                         # S104: 1
grep -hE '(: any\b|as any\b|<any>|any\[\])' $T | wc -l; grep -h TODO $T | wc -l   # S4204, S1135: 0, 0
grep -hE '\bwindow\.' $T | wc -l                                       # S7764: 0
```

Cognitive complexity (`S3776`) and method length (`S138`) are not in "Sonar way core" either; they
cannot be counted this way and wait until the profile is in place and their findings are known.

## Status

Not applied yet. On 27 December 2026 the organization `useyouractive` is on the free plan
(`/api/navigation/organization`: `"subscription":"FREE"`), where own gates and profiles are not
available, and the read-only token may not administer them. The owner applies for the open-source plan
and runs the script with an administrator token.

## Consequences

- Rules and limits change by a pull request on the settings file, reviewed like code.
- Switching on a rule with many findings needs the ticket that repairs them; the daily
  `sonar-tickets.yml` turns the findings of a new rule into tickets.
