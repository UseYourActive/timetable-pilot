## The whole picture
A generated timetable is useful only if it is at least as good as the one the planning office makes by hand. "It looks fine" does not convince a planner or an examiner. This epic turns quality into numbers: the official timetable and ours are scored with the same rules, impossible input is named before planning, and every change of the solver is compared with the version before it. Speed is measured in the same way.

## Goal
It can be shown with numbers that generated timetables are at least as good as the official ones, and that the application stays fast with the data of the whole university.

## Who benefits
- The planning office, which can decide on facts whether to trust the result.
- The author: these numbers are the core of chapter 5 of the thesis.
- The solver engineer, who sees at once whether a change helped.

## What it contains
1. **Make the input honest:** #90 reports input that no timetable can satisfy, and #21 allows more hours a day for the few programmes that cannot fit into six.
2. **Compare with reality:** #89 scores the official timetable with our rules, next to a generated one.
3. **Protect what is reached:** #52 compares the solver of a branch with `main`; #50 checks the speed of the timetable view.
4. **Test the whole way:** #82 uses the application in a browser as a planner does.

The order matters: as long as impossible input counts as a broken rule, a comparison says little about the solver.

## Already there
- Sample data: 0 broken hard rules after 60 seconds.
- Whole university: 51 hard violations left after 5 minutes (13 December 2026); 30 of them come from groups with more than 30 hours a week.
- All 182 sheets appear in about one second, measured by hand.

## Not part of it
- New planning rules, except the daily limit in #21.
- Lowering a rule only to get a better number.
- Exam schedules, which have a quality goal of their own (Q006).

## Done when
- The thesis can quote a table: official against generated, rule by rule, with gap hours of teachers and groups.
- Every hard violation left for the whole university is explained by the input or has a ticket.
- A pull request that makes the solver clearly worse shows it before the merge.
- The first 10 of 182 sheets appear within 2 seconds, checked automatically (Q005).

## Depends on and affects
Uses the official data of the winter term 2026/2027 in `data/umo`. The results go into the thesis epic (#116). The browser tests in #82 have to follow every change of the pages.

## Risks and open questions
- Results differ from run to run and between computers, so comparisons need fixed seeds, several runs and the same machine.
- The official timetable follows habits that our rules do not know. A difference is not always a fault of either side.

## Where to read more
- [Q001 Solver quality]({main}/docs/quality/Q001-solver-quality.md)
- [Q005 Timetable view speed]({main}/docs/quality/Q005-ui-speed.md)
- [Findings about the official timetables]({main}/docs/reference/umo-findings.md)
- [Planning rules R1-R15]({main}/docs/spec.md)
