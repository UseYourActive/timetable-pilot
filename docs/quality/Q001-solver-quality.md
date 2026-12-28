---
status: accepted
date: 2026-12-25
characteristic: Functional suitability, performance efficiency
---

# Solver quality

| Part | Scenario |
| --- | --- |
| Source | Staff member |
| Stimulus | Starts generation |
| Artifact | Planning module |
| Environment | Sample department data, 60 s limit |
| Response | A complete timetable |
| Measure | 0 hard violations. Whole university: fewer hard violations than the previous release at the same time limit |

## Measurement on every pull request

The workflow `Benchmark` (`.github/workflows/benchmark.yml`, #52) runs on pull requests that change planning code, the solver configuration, the weights in `application.properties` or the sample. It builds `main` and the branch, then solves the sample (`data/ai-sit.json`, 251 weekly classes) with `node tools/benchmark/benchmark.mjs run` for `main` and then for the branch on the same runner: seeds 0, 1 and 2, 60,000 local-search steps each, the weights of `application.properties` of each side. One comment on the pull request, updated on every push, lists hard and soft per seed, the median, the time and the score calculations per second; the job summary has the same table.

Why steps and not time: a time limit gives a different number of steps on a busy shared runner, so the scores of two runs differ even with the same code. With a step limit and a fixed seed the score is the same on every machine (`SolverBenchmarkTest`); only the time varies, and times are compared only inside one job. 60,000 steps take about 17 s per seed on a 4-core machine and reach 0 hard with every seed (3,000 steps leave -24 hard, 40,000 steps -5), so both sides fit into the 5 minutes of the job. A safety limit of 60 s per run marks a run that ends by time as not repeatable.

The verdict follows the rule of the R6 measurement below: worse is a lower median hard, or a median soft below the median soft of `main` minus its spread between seeds; better is the same the other way round. Changed weights are listed, because they change what a soft point means. The job reports and does not fail: a worse result is visible before the merge and needs its reason in the pull request.

## Status

Sample: 0 hard after 60 s (2026-12-13). Whole university: -51 hard after 5 minutes (2026-12-13), of which 30 come from groups whose official load is above 30 hours a week.

Daily-hours limit per specialty and course (#21, 2026-12-26), server from `tools/workspace/setup.mjs`, same machine. Sample, 60 s: before (main) -6hard/-504soft, after -6hard/-564soft; the sample has no programme above 30 hours a week, the 6 hard come from part-time capacity as in #46 and the soft difference is within the 60 s spread above. Whole university (`data/umo/zimen-export.json`), 180 s each, same code: before with the limits set to the old fixed 6 (`TIMETABLE_DAILY_HOURS_LIMITS='Корабоводене;4;6'`) -58hard/-18251soft, R6 -30 in 13 matches and 12 R6 import notes; after with the default list (ЕОК 1, ИКТ 1, Изкуствен интелект 1, Корабоводене 4, Топлотехника и инвестиционно проектиране 1, 7 hours each) -45hard/-18790soft, R6 -20 in 15 matches and no R6 import note. The R6 matches left can be solved now, for example "Корабоводене 4к. 1а – петък: 9 ч., граница 7 ч. (на специалността)"; the soft score is 3 % lower after one run each, which is within the spread of single runs and not yet a measured worsening; the seeded repeat at 300 s is the entry "R6 limits per specialty, whole university, 300 s, seeds 0-2" below (#220).

One class per constraint (#17, 2026-12-25), sample, `SampleSolveRun`: at a fixed budget of 3,000,000 score calculations before and after both reach 0hard/-102soft (same search path), in 197 s / 189 s before and 200 s / 192 s after. At 60 s: before 0hard/-212, -222, -220 soft; after -258, -228, -238 soft. The 60 s runs vary by machine load; the first "after" run shared the CPU with a formatter.

Teacher availability and wishes (#49, 2026-12-26), sample, server from `tools/workspace/setup.mjs`, 30 s each on the same machine: before the change -6hard/-1040soft, after it -6hard/-1071soft. The sample has no entered availability, so the new rule `teacher-preference` (R16) matches nothing and R11 blocks the same hours; the soft difference is the spread between 30 s runs on a shared machine, the hard part is unchanged (the 6 hard are part-time classes that do not fit their period, R9/R10/R11, as before). With one teacher's mornings marked unwanted and Monday afternoon impossible, the same 30 s run gave -6hard/-1342soft: no class on the impossible hours, 2 classes in unwanted hours, each named in the explanation ("Желание на …: нежелан понеделник 1. час (07:15), 2. час (08:15)").

Pinning and re-solving (#30, 2026-12-26), sample, server from `tools/workspace/setup.mjs`, 60 s each: a fresh run reached 0hard/-286soft (R15 matches nothing in a fresh run, so the fresh search is unchanged; the value lies in the spread of earlier 60 s runs on a shared machine). A re-solve from it, with no change, moved 2 of 251 classes and reached 0hard/-270soft, of which -20 are those two moves (R15, weight 10): the other rules improved from -286 to -250. `ReSolveTest` checks the same on thirty classes (at most 5 % moved) together with pinned classes, which never move, even when they break a hard rule.

Part-time planning between dates (#46, 2026-12-26), sample, server from `tools/workspace/setup.mjs`, 60 s each. Before (main): 251 weekly classes, 0hard/-286soft. After: 364 classes (251 weekly + 113 part-time sessions of the 41 part-time rows, period 31.08–19.09.2026, holiday 07.09), 0 unassigned, -6hard/-512soft. Every hard violation comes from two teachers whose part-time sessions exceed their free 3-hour blocks: Г. Копчев (35 sessions, 34 blocks in the period) and И. Иванова (32 sessions, 29 free blocks once her weekly commitments of term week 1 are taken off); the violations list names both as the cause (`PartTimeCapacity`). The full-time classes keep 0 hard violations. Steps on the way: one session per specialty -44hard/-1549soft; term weeks for clashes -36hard/-1063soft; one lecture stream for several specialties -14hard/-1920soft; weekly commitments only from the term start -5hard/-807soft; R7 on the weekly timetable only -6hard/-512soft (the hard part varies with the placement of the weekly classes, which changes the free blocks).

### R6 limits per specialty, whole university, 300 s, seeds 0-2

#220, 2026-12-26. `SampleSolveRun 300 data/umo/zimen-export.json` (no part-time lessons, the weights of the runner), 6 runs one after the other on the same machine (4 CPUs, Linux), order old 0, list 0, old 1, list 1, old 2, list 2. Old limit: `-Ddaily-hours.limits='Корабоводене;4;6'` (6 hours for every subgroup). List: no property, the five 7-hour entries of `application.properties` (ЕОК 1, ИКТ 1, Изкуствен интелект 1, Корабоводене 4, Топлотехника и инвестиционно проектиране 1). Seed with `-Dseed=<n>`. R6 is the `max-daily-hours` line (score and matches). A short unit-test run overlapped the first run (old, seed 0).

| Seed | Old limit: hard / soft / R6 | List: hard / soft / R6 |
| --- | --- | --- |
| 0 | -45 / -17553 / -30 (12 matches) | -28 / -17439 / -17 (13 matches) |
| 1 | -42 / -18722 / -30 (13 matches) | -28 / -17455 / -17 (13 matches) |
| 2 | -44 / -18216 / -30 (12 matches) | -29 / -17138 / -18 (14 matches) |
| Median | -44 / -18216 / -30 | -28 / -17439 / -17 |
| Min-max spread | hard -45..-42 (3), soft -18722..-17553 (1169), R6 -30..-30 (0) | hard -29..-28 (1), soft -17455..-17138 (317), R6 -18..-17 (1) |

Verdict: **not worse**. The rule: the median soft with the list (-17439) must be at least the median soft with the old limit minus its spread (-18216 - 1169 = -19385), and the median hard with the list (-28) not lower than with the old limit (-44). Both hold; the list is in fact better on both sides, by 16 hard (13 of them R6) and 777 soft. The 3 % soft loss of the single 180 s run of #21 was noise. The R6 examples printed for the list runs are listed programmes still above their 7 hours on one day, for example "Корабоводене 4к. 1а – четвъртък: 9 ч., граница 7 ч." and "ЕОК 1к. 1а – четвъртък: 8 ч., граница 7 ч."; the 7-hour limits do not cost quality, so no change of R6 follows from this measurement.
