---
status: accepted, `low-contrast`, `tiny-text`, `nested-cards` and `line-length` block
date: 2026-12-28
characteristic: Usability (user interface aesthetics)
---

# Design check of the rendered pages

With the Impeccable detector; low contrast, too small text, nested cards and too long lines block a merge, a rule
without a verdict is a hint.

- Tickets: #217, #446 and #447 (blocking), epic #219; the guide is [`docs/design.md`](../design.md)

## Scenario
A pull request changes the client (`frontend/**`). The job `design` of `ci.yml` starts the Compose stack, fills it
with the sample by the main path of the browser tests, and opens every page (Моят разпис, Разписи, Изпити as a
visitor; all seven tabs as a planner) at **1280 × 800** and **390 × 844**. The detector of
[Impeccable](https://github.com/pbakaus/impeccable) measures each page as the browser shows it and the job
keeps one comment `<!-- design-scan -->` on the pull request with one row per rule. The comment names the scanned
commit (the head of the pull request) and links the run. A pull request that does not
change the client, `tools/design/`, `.nvmrc` or `ci.yml` is not scanned (`designChanged` in `tools/ci/changes.mjs`). On `main`
a scan is always chosen.

A chosen scan is left out when the job has passed with the same files in the last seven days, in a pull request or on
`main` (#960, "Reused results" in [`docs/agents/README.md`](../agents/README.md)). The comment then still describes the
older commit that it names. Manual runs and the nightly always scan.

**Measure:** the rules with the verdict *block* or *useful* find nothing on the pages (goal of epic #219, after #218).

## One command
`cd frontend && npm run design:scan` (`tools/design/scan.mjs`) against the stack of `node tools/e2e/stack.mjs`.
`DESIGN_BASE_URL` points it at another client; `DESIGN_SESSION_TOKEN=$(cat .run/staff-token)` lets the agent
workspace, which has no auth service, answer the login with its token. It writes `design-scan/findings.json`,
`design-scan/report.md` and one annotation per rule.

How: Playwright starts Chromium with its DevTools port on 127.0.0.1, logs in, opens a page and waits until
loading bars and transitions are over; then `impeccable detect --cdp <port> --target #<page> --json --no-config`
reads that open page. The detector never loads, resizes or navigates the page itself, so the login, the data and
the width are the ones of our browser.

## What blocks
The job `design` is a need of `ci-ok`, so a pull request cannot merge while it is red (#446). Its step "Gate"
fails the job when:

- a rule with the verdict *block* found something that is not excused: `low-contrast`, `tiny-text`, `nested-cards` or
  `line-length`;
- the test with planted faults (`tools/design/planted.test.mjs`: grey `#cccccc` text on white, 10 px body text, an
  outlined card in an outlined card and lines of about 120 characters)
  did not pass, because then the detector may miss faults;
- the scan crashed or produced no page view (`node tools/design/report.mjs --gate` reads `design-scan/findings.json`).

A failed step before the scan (build, stack, sample) fails the job too. The comment, the job summary, the artifact
`design-scan` and the end of the stack come in every case, the marker of a passed scan only after a green gate; the comment names the blocking rules first, or the step
that failed (`report.mjs --crash`). A blocking rule gives an error annotation, every other rule and a crash a warning.
Findings of *useful* and *new* rules are a hint. A red job: repair the page, or argue another verdict here and in
`rules.mjs`.

**Excuses:** a single case that `docs/design.md` allows on purpose goes into the list `EXCUSED` of
`tools/design/rules.mjs` as `{ rule, page, selector, reason }`; the reason names the design rule (a unit test checks
it). The gate skips exactly this rule, page and selector, and the comment lists the finding as "excused". The list is
empty: #218 repaired every case, and the scan of 29 December 2026 (20 page views, run 52487406992) found neither rule.

**Limit of `nested-cards`:** measured on Импорт, an inner outlined `Paper` that holds only a title is not reported; with
one sentence more it is. The review against D4.1 still has to look for such a frame.

## Licence, dependencies, network
- **Licence:** Apache 2.0, the npm launcher `impeccable` and the engine `@impeccable/cli-linux-x64` alike.
- **Version:** `impeccable` **4.13.21** (dist-tag `latest`, not the `beta` 4.13.22) pinned exactly in
  `frontend/package.json`; it pins its engine `@impeccable/cli-linux-x64` 0.1.56 and the lock file holds its
  hash. The launcher has no dependencies; the engine is one native binary of 31 MB. The other platforms are
  optional dependencies and are not installed on Linux.
- **Download:** the launcher would download the engine from GitHub releases (checked against a SHA-256 in the
  package) only when the platform package is missing; `npm ci` installs it, so it never does.
- **Network:** the binary knows a telemetry channel, an update check, a sign-in offer and account features of
  impeccable.style. `scan.mjs` turns all of them off (`IMPECCABLE_OFFLINE`, `IMPECCABLE_NO_TELEMETRY`,
  `IMPECCABLE_NO_UPDATE_CHECK`, `IMPECCABLE_NO_SIGN_IN_OFFER`, `IMPECCABLE_NO_STALENESS_CHECK`,
  `IMPECCABLE_NO_BROWSER`, `DO_NOT_TRACK`) and passes `--no-config`. Measured on 28 December 2026 with
  `strace -f -e trace=connect,execve` around `node --test tools/design/planted.test.mjs`: the detector process
  opened **only 127.0.0.1:9334**, the DevTools port of our browser. A file scan without the variables opened no
  connection either. (A local Google Chrome itself called Google's servers; CI uses the Chromium of Playwright.)
- **No model, no key:** the rules are fixed code in the binary (`impeccable detect --list-rules`: 63 rules).

## Verdicts on the rules
Every rule that found something on our pages or on the planted page. Scan of 28 December 2026: the workspace
client (Vite) with the sample planned for 10 s, 20 page views. The machine-readable copy is
`tools/design/rules.mjs` (`report.test.mjs` checks that both agree); *off* rules are only counted in the comment.

| Rule | Found on | Example | Verdict | Reason |
| --- | --- | --- | --- | --- |
| `nested-cards` | Изпити, Импорт, Настройки (planner, both widths), 6× | `Paper outlined` inside `Paper outlined` | block | Two frames for one task, against D4.1 and the one-card-per-task layout of the guide; #218 removed the inner frames |
| `line-length` | Настройки (planner, desktop), 1× | ~121 characters a line in a `body2` hint | block | D4.2 keeps a form and its text at most 640 px wide; the hint ran over the whole card until #218 |
| `low-contrast` | the planted page only | 1.6:1, `#cccccc` on `#ffffff` | block | WCAG 1.4.3; the theme passes it (`theme.test.ts`, axe in the e2e job) |
| `tiny-text` | the planted page only | 10 px body text | block | D3.2: nothing under 13 px outside the timetable sheet |
| `flat-type-hierarchy` | Моят разпис, Импорт, Настройки, 8× | h2 16, h6 18, h1 22 px: step 1.22:1, the rule wants 1.25:1 | off | D3 chose a small fixed scale for a dense tool; a larger step costs table rows on every page. A false alarm for this kind of application |
| `straggler` | Разписи (planner, phone), 1× | "преместите." alone on the last line | off | Long Bulgarian words at 390 px; taste, not a fault (epic #219: taste is a remark) |

A rule that is not in the table appears in the comment as *new* until it is judged here and in `rules.mjs`.
`body-text-viewport-edge` fired on a first version of the planted page with no padding; it did not fire on ours.

## Which rules may block
1. `low-contrast` and `tiny-text`: measured, no taste in them, and they agree with axe and D3.2. Done: they block since #446.
2. `nested-cards` and `line-length`: #218 repaired the six findings and the one above. Done: they block since #447.
3. Not `flat-type-hierarchy` and `straggler` (off), and no new rule before it has a verdict here.

Proof of 2: with an outlined `Paper` planted inside the first card of Импорт, `design` and `ci-ok` were red
([run 52493104972](https://github.com/UseYourActive/timetable-pilot/actions/runs/52493104972)); the commit is reverted.

Blocking means the verdict *block* in `rules.mjs` and in the table above.
