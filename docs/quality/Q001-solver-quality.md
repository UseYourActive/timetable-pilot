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

### R6 limits for whole classes, whole university, 300 s, seeds 0-2

#527, 2026-12-28. The 7-hour limits of #220 could not be kept: a class of 2 or 3 hours cannot be split, so 12 subgroups had 17 hours above the limit in every timetable. The limits are now 8 hours for ЕОК 1, ИКТ 1, Изкуствен интелект 1 and Топлотехника и инвестиционно проектиране 1, and 9 for Корабоводене 4. `Feasibility.check` on `data/umo/zimen-export.json` returns 12 R6 findings with 7 hours for the five programmes and none with the new limits.

Same runner and data as in #220, 4 runs one after the other on one machine (4 CPUs, Linux). Repeat with `cd timetable-app; java -Dseed=0 -cp "target/test-classes:target/classes:target/quarkus-app/lib/main/*" bg.tuvarna.timetable.planning.control.SampleSolveRun 300 ../data/umo/zimen-export.json`; the 7-hour side adds `-Ddaily-hours.limits=` with the five programmes at 7.

| Seed | 7 hours, #220 (other machine): hard / soft / R6 | 7 hours, this machine | 8 and 9 hours, this machine |
| --- | --- | --- | --- |
| 0 | -28 / -17439 / -17 | -34 / -18282 / -17 (13 matches) | -22 / -17729 / 0 |
| 1 | -28 / -17455 / -17 | not run | -23 / -17507 / 0 |
| 2 | -29 / -17138 / -18 | not run | -21 / -18934 / 0 |
| Median | -28 / -17439 / -17 | | -22 / -17729 / 0 |

Reading: R6 (`max-daily-hours`) went from 17 hard points to 0 with every seed. On the same machine and seed the total is better by 12 hard and 553 soft. This machine got less far in 300 s than the one of #220 (-34 against -28 with the same seed and limits), so the two machines are not compared with each other. The hard points that are left are clashes that a longer run may still remove:

| Run on this machine | room-conflict | teacher-conflict | student-group-conflict | Sum without R6 |
| --- | --- | --- | --- | --- |
| 7 hours, seed 0 | -6 | -8 | -3 | -17 |
| 8 and 9 hours, seed 0 | -13 | -7 | -2 | -22 |
| 8 and 9 hours, seed 1 | -7 | -11 | -5 | -23 |
| 8 and 9 hours, seed 2 | -8 | -9 | -4 | -21 |

The new limits left 4 to 6 more clashes than the one control run. One control run cannot show whether that is the spread between runs or an effect of the limits; the total is better in each case.

The runs above were made before the change of #526 (next section). With both changes together, 300 s, two runs partly at the same time, each on its own physical core (`taskset`):

| Seed | Hard | Soft | R6 | student-gaps | teacher-gaps | lectures-only-day | sport-last |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 0 | -8768 | 0 | -4714 | -974 | -2880 | -200 |
| 1 | 0 | -8779 | 0 | -4682 | -977 | -2780 | -340 |

No hard rule is broken any more: the clashes left in the slower runs were a matter of time, not of the limits. The soft score is close to the -8612 that #526 reached with the 7-hour limits.

### Equal joiners first in the conflict rules

#526, 2026-12-28. `TeacherConflict` and `StudentGroupConflict` (and in the exams `TeacherConflict` and `SittingsTogether`) compared the id before the day, so Timefold walked through about half of the classes for each move. Now `equal` comes first, then `overlapping`, `lessThan` and `filtering`; `JoinerOrderTest` checks the order. No rule, level or weight changed.

Speed on the sample, `SolverBenchmark --seeds=0,1,2 --steps=60000`, both sides one after the other on the same machine (4 CPUs, Linux):

| Seed | Score before and after | Before (`main`): s / calculations per second | After: s / calculations per second |
| --- | --- | --- | --- |
| 0 | 0hard/-1644soft | 12.7 / 13493 | 6.5 / 26583 |
| 1 | 0hard/-1678soft | 12.4 / 13889 | 6.0 / 28818 |
| 2 | 0hard/-1900soft | 12.4 / 13933 | 6.0 / 28714 |
| Median | 0hard/-1678soft | 12.4 / 13889 | 6.0 / 28714 (2.07 times) |

Whole university, `SampleSolveRun 300 data/umo/zimen-export.json` with `-Dseed=0`, one run per side at the same time, each on its own physical core (`taskset`):

| Rule | Before: score (matches) | After: score (matches) |
| --- | --- | --- |
| max-daily-hours (R6) | -17hard (13) | -17hard (13) |
| teacher-conflict (R10) | -6hard (6) | 0 |
| room-conflict (R10) | -5hard (5) | 0 |
| student-group-conflict (R10) | -3hard (3) | 0 |
| lectures-only-day (R7) | -7420soft (371) | -2820soft (141) |
| sport-last (R8) | -1980soft (99) | -280soft (14) |
| teacher-gaps (R13) | -1356soft (381) | -1016soft (317) |
| student-gaps (R13) | -7650soft (1013) | -4496soft (696) |
| **Total** | **-31hard / -18406soft** | **-17hard / -8612soft** |

The "before" run is a little worse than seed 0 of #220 and #89 (-28hard/-17439soft), probably because two solvers shared the machine. The 17 hard points left are all R6 with the 7-hour limits; the limits of #527 (section above) remove them. The generated side of the comparison below was measured before this change.

### vs official: the planning office's timetable scored with our rules

#89, 2026-12-28. `OfficialScoreRun 300` with `-Dseed=0` on `data/umo/zimen-export.json` (winter 2026/2027, 2437 weekly classes, no part-time lessons, the weights and R6 limits of `SampleSolveRun`), 4 CPUs, Linux. The official timetable is the `_official` of every row, put onto the classes of the import (`OfficialTimetable`, test sources) and scored with `SolutionManager.analyze`, without solving. The generated one is a 300 s solve of the same problem; it repeats seed 0 of #220 exactly (-28hard/-17439soft). Repeat with `cd timetable-app; java -Dseed=0 -cp "target/test-classes:target/classes:target/quarkus-app/lib/main/*" bg.tuvarna.timetable.planning.control.OfficialScoreRun 300` (`0` scores the official timetable only, in about 2 s).

Official classes: 2228 placed with time and room; 111 with the official time but no room (room text empty, unknown or more than one catalog room; they count for the time rules, not for the room rules); 98 unplaced without `_official` (the sport classes); 0 with a day or start hour off the grid; 100 whose official length differs from ours (they keep our length).

| Rule | Spec | Official: matches / score | Generated: matches / score | Generated - official (matches) |
| --- | --- | --- | --- | --- |
| class-start | R1 | 83 / -83hard | 0 / 0 | -83 |
| lunch-break | R5 | 17 / -17hard | 0 / 0 | -17 |
| max-daily-hours | R6 | 98 / -189hard | 13 / -17hard | -85 |
| room-conflict | R10 | 554 / -554hard | 5 / -5hard | -549 |
| teacher-conflict | R10 | 871 / -871hard | 3 / -3hard | -868 |
| student-group-conflict | R10 | 19 / -19hard | 3 / -3hard | -16 |
| room-type | R12 | 290 / -290hard | 0 / 0 | -290 |
| lectures-only-day | R7 | 318 / -6360soft | 364 / -7280soft | +46 |
| sport-last | R8 | 0 / 0 | 88 / -1760soft | +88 |
| teacher-gaps | R13 | 132 / -302soft | 396 / -1365soft | +264 |
| student-gaps | R13 | 173 / -684soft | 985 / -7034soft | +812 |
| **Total** | | **-2023hard / -7346soft** | **-28hard / -17439soft** | |
| Teacher gap hours | R13 | 302 | 1365 | +1063 |
| Subgroup gap hours | R13 | 342 | 3517 | +3175 |

Every other rule has 0 matches on both sides. Gap hours are counted with `DayLoad.gapHours` per teacher and day and per subgroup and day over the classes with a time, independent of weights.

Reading: the generated timetable keeps the hard rules far better (-28 against -2023), the official one has far fewer gaps (342 against 3517 subgroup gap hours). Caveats:

- Most official hard violations are a difference of model, not of quality. In 475 teacher time slots the official sheet holds rows of the same subject in the same room together that our import keeps as separate classes (for example the labs of 1а and 1б at once, without a union number), which gives teacher and room conflicts. The 290 room-type matches are official rooms of another kind than the class needs (no pinning of rooms in the generated run, see `data/umo/README.md`). The 83 class-start and 17 lunch-break matches are official start hours our grid does not allow, partly the 100 classes with another length.
- The official gaps are low partly because of the same joining: a class that overlaps another of the same group or teacher adds no gap. The 98 sport classes are missing from the official side, so R8 cannot match there and their gaps are not counted.
- The generated soft score is dominated by R7 and R13; a 300 s run on 2437 classes has not converged, so the gap difference is an upper bound for this time limit, not for the solver.
