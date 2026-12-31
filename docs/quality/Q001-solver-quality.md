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

Why steps and not time: a time limit gives a different number of steps on a busy shared runner, so the scores of two runs differ even with the same code. With a step limit and a fixed seed the score is the same on every machine (`SolverBenchmarkTest`); only the time varies, and times are compared only inside one job. 60,000 steps reach 0 hard with every seed (#597). They took 22 to 53 s per seed on the runners of GitHub (six runs of 2026-12-31, #999), about twice as long as before R19 (#885); R19 is withdrawn since #1003. A safety limit of 120 s per seed marks a run that ends by time as not repeatable and fails the job with exit code 3. The job limit is 15 minutes: the safety limit for all six seeds plus 3 minutes for the builds and the rest, so a seed that is too slow is named in the log before GitHub cancels the job (`tools/benchmark/benchmark.test.mjs` checks the relation).

The verdict follows the rule of the R6 measurement below: worse is a lower median hard, or a median soft below the median soft of `main` minus its spread between seeds; better is the same the other way round. Changed weights are listed, because they change what a soft point means. The job reports and does not fail: a worse result is visible before the merge and needs its reason in the pull request.

## Status

Soft scores measured with R19 (`building-change`), from #885 (2026-12-30) until #1003 (2026-12-31), cannot be compared with later ones: the rule is withdrawn and its points are gone ([the entry of #1003](#without-the-rule-about-buildings-r19-withdrawn)). Gap hours and hard scores are counted as before.

Soft scores measured before #996 (2026-12-31) are not comparable with later ones: R20 (`teacher-daily-hours`, weight 5) is a new soft rule ([the entry of #996](#long-days-of-teachers-r20)). Gap hours and hard scores are counted as before.

Soft scores measured before #885 (2026-12-30) are not comparable with later ones: R19 (`building-change`, weight 1), withdrawn since #1003, was a new soft rule ([the entry of #885](#rooms-in-the-same-building-r19)). Gap hours and hard scores are counted as before.

Soft scores measured before #882 (2026-12-29) are not comparable with later ones: R18 (`short-night`, weight 5) is a new soft rule ([the entry of #882](#short-nights-r18)). Gap hours and hard scores are counted as before.

Soft scores measured before #881 (2026-12-29) are not comparable with later ones: R17 (`single-class-day`, weight 5) is a new soft rule, so the same timetable gets a lower score ([the entry of #881](#days-with-a-single-class-r17)). Gap hours and hard scores are counted as before.

Soft scores measured before #528 (2026-12-29) are not comparable with later ones: R13 now counts idle hours per week ([the entry of #528](#idle-hours-counted-per-week-r13-and-against-the-official-timetable)).

Sample: 0 hard after 60 s (2026-12-13). Whole university: -51 hard after 5 minutes (2026-12-13), of which 30 come from groups whose official load is above 30 hours a week.

Daily-hours limit per specialty and course (#21, 2026-12-26), server from `tools/workspace/setup.mjs`, same machine. Sample, 60 s: before (main) -6hard/-504soft, after -6hard/-564soft; the sample has no programme above 30 hours a week, the 6 hard come from part-time capacity as in #46 and the soft difference is within the 60 s spread above. Whole university (`data/umo/zimen-export.json`), 180 s each, same code: before with the limits set to the old fixed 6 (`TIMETABLE_DAILY_HOURS_LIMITS='Корабоводене;4;6'`) -58hard/-18251soft, R6 -30 in 13 matches and 12 R6 import notes; after with the default list (ЕОК 1, ИКТ 1, Изкуствен интелект 1, Корабоводене 4, Топлотехника и инвестиционно проектиране 1, 7 hours each) -45hard/-18790soft, R6 -20 in 15 matches and no R6 import note. The R6 matches left can be solved now, for example "Корабоводене 4к. 1а – петък: 9 ч., граница 7 ч. (на специалността)"; the soft score is 3 % lower after one run each, which is within the spread of single runs and not yet a measured worsening; the seeded repeat at 300 s is the entry "R6 limits per specialty, whole university, 300 s, seeds 0-2" below (#220).

One class per constraint (#17, 2026-12-25), sample, `SampleSolveRun`: at a fixed budget of 3,000,000 score calculations before and after both reach 0hard/-102soft (same search path), in 197 s / 189 s before and 200 s / 192 s after. At 60 s: before 0hard/-212, -222, -220 soft; after -258, -228, -238 soft. The 60 s runs vary by machine load; the first "after" run shared the CPU with a formatter.

Teacher availability and wishes (#49, 2026-12-26), sample, server from `tools/workspace/setup.mjs`, 30 s each on the same machine: before the change -6hard/-1040soft, after it -6hard/-1071soft. The sample has no entered availability, so the new rule `teacher-preference` (R16) matches nothing and R11 blocks the same hours; the soft difference is the spread between 30 s runs on a shared machine, the hard part is unchanged (the 6 hard are part-time classes that do not fit their period, R9/R10/R11, as before). With one teacher's mornings marked unwanted and Monday afternoon impossible, the same 30 s run gave -6hard/-1342soft: no class on the impossible hours, 2 classes in unwanted hours, each named in the explanation ("Желание на …: нежелан понеделник 1. час (07:15), 2. час (08:15)").

Pinning and re-solving (#30, 2026-12-26), sample, server from `tools/workspace/setup.mjs`, 60 s each: a fresh run reached 0hard/-286soft (R15 matches nothing in a fresh run, so the fresh search is unchanged; the value lies in the spread of earlier 60 s runs on a shared machine). A re-solve from it, with no change, moved 2 of 251 classes and reached 0hard/-270soft, of which -20 are those two moves (R15, weight 10): the other rules improved from -286 to -250. `ReSolveTest` checks the same on thirty classes (at most 5 % moved) together with pinned classes, which never move, even when they break a hard rule.

Part-time planning between dates (#46, 2026-12-26), sample, server from `tools/workspace/setup.mjs`, 60 s each. Before (main): 251 weekly classes, 0hard/-286soft. After: 364 classes (251 weekly + 113 part-time sessions of the 41 part-time rows, period 31.08–19.09.2026, holiday 07.09), 0 unassigned, -6hard/-512soft. Every hard violation comes from two teachers whose part-time sessions exceed their free 3-hour blocks: Г. Копчев (35 sessions, 34 blocks in the period) and И. Иванова (32 sessions, 29 free blocks once her weekly commitments of term week 1 are taken off); the violations list names both as the cause (`PartTimeCapacity`). The full-time classes keep 0 hard violations. Steps on the way: one session per specialty -44hard/-1549soft; term weeks for clashes -36hard/-1063soft; one lecture stream for several specialties -14hard/-1920soft; weekly commitments only from the term start -5hard/-807soft; R7 on the weekly timetable only -6hard/-512soft (the hard part varies with the placement of the weekly classes, which changes the free blocks).

Dated absences in R11 (#531, 2026-12-28), sample with part-time classes (364 classes, 113 of them part-time, period 31.08–19.09.2026), server from `tools/workspace/setup.mjs`, same machine, one run of 60 s each:

| | Score | Part-time classes during an absence | R10 | R11 |
| --- | --- | --- | --- | --- |
| Before | -6hard/-806soft | 8: И. Иванова 4, М. Тодорова 2, Д. Стоянова 1, Д. Петрова 1 | 6 | 0 |
| After | -10hard/-807soft | 3: И. Иванова 3 | 6 | 4 |

The hard score is lower because the rule now counts what it did not see before, not because the plan is worse. `PartTimeCapacity` names two teachers as short of blocks in this run: И. Иванова (32 sessions, 25 free blocks; 29 before, her absences on 12, 14 and 15 September take four) and Г. Копчев (35 sessions, 32 free blocks). They lack 7 + 3 = 10 blocks, so -10 is the best this placement of the weekly classes allows. The three other absent teachers have enough blocks and no class during an absence any more. The fourth R11 match is a weekly commitment of И. Иванова on 17.09. Repeat with the timetable tool: `plan_sample` with 60 seconds, then `explain_result` for R11 lists the classes and the causes.

### Starting from a timetable of an older import

#896, 2026-12-30, commit `bb072a0f`. **After one corrected perfokarta, a run that starts from the timetable of the older import keeps 96.8 % of the recognised classes at the same time and room; a fresh run keeps 6.0 %.** No rule, weight or solver setting changed.

Sample `data/ai-sit.json` with part-time classes, server from `node tools/workspace/setup.mjs`, 60 s per run, one run each. Run A plans the sample from nothing. The second import lacks one lab row, „Бази от данни“ of group 2а (645 rows instead of 646, 250 weekly classes). Run B plans it from nothing and run C from run A. A ran alone; B and C ran at the same time, so both had the same conditions. Nothing else was built or tested meanwhile. Machine: AMD EPYC 7763, 2 physical cores with 2 threads each, 16 GB, Linux 7.0.0-1024-azure.

`GET /class-matches` for run A and the second import: 250 recognised, 0 new, 1 removed. Every class is placed in all three runs, so the share is (250 - `MOVED` lines) / 250.

| Run | Score | `MOVED` against A | Same time and room |
| --- | --- | --- | --- |
| A, sample from nothing | -8hard/-707soft | | |
| B, corrected import from nothing | -10hard/-656soft | 235 | 15 of 250 (6.0 %) |
| C, corrected import from A | -8hard/-812soft | 8 | 242 of 250 (96.8 %) |

The hard score of C is no worse than that of B. All hard points are R10 and R11 in each run (`GET /violations`). The soft score of C contains 80 points of R15 for the 8 moved classes, which a fresh run never has. One run per side shows the size of the difference in kept classes, not the spread of the scores.

Repeat, with `H="Authorization: Bearer $(cat .run/staff-token)"` and `U=http://localhost:8095/api`:

```bash
jq '(.teachers[].years[].perfokartas[] | select(.id=="e4b84d46-e473-45e7-a2c5-e0a351464b8f").rows) |= del(.[0])' data/ai-sit.json > /tmp/corrected.json
curl -s -H "$H" -H 'Content-Type: application/json' --data-binary @data/ai-sit.json "$U/datasets?name=older"        # id: D1
curl -s -H "$H" -H 'Content-Type: application/json' --data-binary @/tmp/corrected.json "$U/datasets?name=corrected"  # id: D2
curl -s -H "$H" -H 'Content-Type: application/json' -d '{"datasetId":"D1","timeLimitSeconds":60}' $U/timetables     # A; wait for SOLVED
curl -s -H "$H" "$U/timetables/A/class-matches?datasetId=D2"
curl -s -H "$H" -H 'Content-Type: application/json' -d '{"datasetId":"D2","timeLimitSeconds":60}' $U/timetables     # B
curl -s -H "$H" -H 'Content-Type: application/json' -d '{"datasetId":"D2","timeLimitSeconds":60,"fromTimetableId":"A"}' $U/timetables  # C
curl -s -H "$H" "$U/timetables/C/changes?against=A" | jq '[.lines[].kind] | group_by(.) | map({(.[0]): length}) | add'  # the same for B
```

### Commitments that are the hours a teacher asks for

#899, 2026-12-29. **With the entries of three teachers lifted and their other hours painted as impossible, 11 of their 12 weekly classes lie at a time their note allows; as imported it is 5 of 12.** No rule, weight or solver setting changed.

Sample `data/ai-sit.json` with part-time classes, server from `tools/workspace/setup.mjs`, 25 s per run, the runs one after the other in the order a, b, a, b, nothing else built or tested meanwhile. Machine: AMD EPYC 7763, 4 CPUs, Linux. Teachers are named by their position in the file, from 0.

| Teacher | The note allows (a class counts when all its hours lie there) |
| --- | --- |
| 1 | Monday to Wednesday 17:15-19:00 |
| 21 | Thursday 9:00-13:00 |
| 24 | Monday, Wednesday, Friday; Tuesday and Thursday from 15:00 |

- (a) as imported: no decision, no painted hours.
- (b) every liftable entry of the three lifted (`PUT /api/teacher-commitments`, `lifted: true`), and every hour of Monday to Saturday outside the table painted `UNAVAILABLE` (`PUT /api/teacher-availability`).

| Run | Score | R10 / R11 | Teacher 1 | Teacher 21 | Teacher 24 | Together |
| --- | --- | --- | --- | --- | --- | --- |
| a, first | -10hard/-295soft | 6 / 4 | 0 of 3 | 0 of 3 | 5 of 6 | 5 of 12 |
| b, first | -10hard/-361soft | 4 / 6 | 3 of 3 | 2 of 3 | 6 of 6 | 11 of 12 |
| a, second | -10hard/-295soft | 6 / 4 | 0 of 3 | 0 of 3 | 5 of 6 | 5 of 12 |
| b, second | -10hard/-361soft | 4 / 6 | 3 of 3 | 2 of 3 | 6 of 6 | 11 of 12 |

Both runs of a side gave the same places for these classes and the same score, so the second run repeats the first and says nothing about the spread between seeds. The class left over in (b) is of teacher 21, on Monday at 11:15: an hour painted as impossible, so it is one of the hard points of R11. All ten hard points of (a) are part-time classes of the two teachers with too few free blocks (#46, #531). The hard score is the same on both sides, although (b) has this extra point; the soft score is 66 points lower. The idea (#879) had found 4 and 11 of 12.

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

The "before" run is a little worse than seed 0 of #220 and #89 (-28hard/-17439soft), probably because two solvers shared the machine. The 17 hard points left are all R6; #527 looks at them. The runs with three seeds and the generated side against the official timetable after this change are the next entry (#591).

### A better search for the whole university

#597, 2026-12-29. Only the local search in `solverConfig.xml` changed, together with one move of our own (`planning/control/moves/NextToMoveFactory`); no rule, level, weight or limit. The [curve of #596](#whole-university-over-time) below says that the search was slow and did not stand still: after 1200 s it still gained 30 % soft in the next 600 s. So the variants try to gain more per step, and to spend less time on worse timetables.

`SampleSolveRun` on `data/umo/zimen-export.json` (2437 weekly classes), two runs at a time, each pinned to its own physical core (`taskset -c 0,1` and `taskset -c 2,3`), the server stopped. Machine: AMD EPYC 9V74, 2 physical cores with 2 threads each, 16 GB, Linux 7.0.0-1024-azure, Java 21.0.13. Nothing was unplaced in any run. Repeat with the command of #596; for a variant, put a folder with its own `solverConfig.xml` first on the classpath. `SampleSolveRun` now prints the score calculations per second (`SPEED`).

**Screening, 120 s.** Each row changes one thing against `main`; the last two combine two.

| Setting | Seed | Time | Hard | Soft | Gap hours of subgroups | Gap hours of teachers | Score calculations per second |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `main`: `<localSearch/>`, so change and swap moves 1 : 1, late acceptance 400 | 0 | 120 s | -17 | -13515 | 3127 | 1181 | 9774 |
| Late acceptance 50 instead of 400 | 0 | 120 s | -17 | -5244 | 1572 | 680 | 9878 |
| Ruin and recreate next to change and swap (2 to 6 classes, only the time, weight 0.02 against 1 and 1) | 0 | 120 s | -21 | -13204 | 2946 | 1092 | 16130 |
| A separate change move for the room only (time 6 : room 1 : swap 3) | 0 | 120 s | -17 | -14254 | 3282 | 1410 | 10745 |
| Own move `NextToMoveFactory` next to change and swap (2 : 1 : 1) | 0 | 120 s | -17 | -8457 | 1815 | 807 | 8037 |
| Own move and late acceptance 50 | 0 | 120 s | -17 | -2227 | 491 | 365 | 7938 |
| **Own move and late acceptance 10 (chosen)** | 0 | 120 s | -17 | -1141 | 114 | 53 | 8235 |

What the table says:

- **Shorter late acceptance.** A move is accepted when it is not worse than the present score or than the score that many steps ago. With 400 steps and 2437 classes the search keeps accepting worse timetables for longer than the run lasts. 50 halves the gap hours without any new move.
- **Own move.** It puts a class before or after another class of the same subgroup or teacher (three of four), or lets the two change their times (one of four), and gives each a free room in the same step. A random change of only the time rarely lands beside another class, and when it does the old room is often taken. Beside a class of three hours one hour stays free, because classes start with a period. The move skips times at which the teacher or a subgroup is busy with a third class; change and swap still reach every timetable. In an exchange the two new places are not checked against each other: two classes of different length that are close together can overlap afterwards, even in one room, and the conflict rules (R10) then penalise the move. It never takes a pinned class, and only uses the candidate times and rooms of a class (`NextToMoveFactoryTest`).
- **Ruin and recreate** makes more score calculations per second, but they go into placing the ruined classes again: 4 hard points worse and only 6 % fewer gap hours of subgroups. It misses the rule below by the hard score and by 4 points of the 10 %.
- **A separate room move** is worse than `main` on both soft (739 points) and gap hours of subgroups (5 % more): the likely cause is that fewer swaps are tried.

**Comparison, 300 s.** `main` and the chosen search ran at the same time for each seed.

| Setting | Seed | Time | Hard | Soft | Gap hours of subgroups | Gap hours of teachers | Score calculations per second |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `main` | 0 | 300 s | -17 | -9290 | 2501 | 1068 | 7484 |
| Chosen | 0 | 300 s | -17 | -1031 | 92 | 27 | 5594 |
| `main` | 1 | 300 s | -17 | -8817 | 2329 | 1019 | 8422 |
| Chosen | 1 | 300 s | -17 | -1037 | 110 | 37 | 7200 |

**Verdict: better** by the rule of the ticket (for both seeds: hard not lower, soft not lower, at least 10 % fewer gap hours of subgroups). Hard is the same, soft is 89 % and 88 % better, and the gap hours of subgroups are 96 % (2501 to 92) and 95 % (2329 to 110) fewer. All 17 hard points are still R6 in 13 matches (#527). In the run of seed 0 most of the soft score left is R7: -820 in 41 matches; R13 has -184 for subgroups and -27 for teachers, and R8 nothing. The two runs of #596 with the old search had -1950 and -1823 soft after 1800 s, on another machine.

**The sample** (251 classes), `main` and the chosen search on the same machine:

| Seed | 60,000 steps, `main`: hard / soft | 60,000 steps, chosen | 60 s, `main` | 60 s, chosen |
| --- | --- | --- | --- | --- |
| 0 | 0 / -1390 | 0 / -62 | 0 / -130 | 0 / -38 |
| 1 | -1 / -1468 | 0 / -70 | 0 / -116 | 0 / -56 |
| 2 | 0 / -1554 | 0 / -98 | 0 / -134 | 0 / -92 |
| Median | 0 / -1468 | 0 / -70 | 0 / -130 | 0 / -56 |

The verdict of the benchmark is "better". A step takes about twice as long as before (about 10 s against 5 s for 60,000 steps), because the shorter memory rejects more moves before it accepts one, so the comparison at 60 s per seed counts: it is better for each seed too.

**What it costs: the sample with part-time classes.** 364 classes (251 weekly, 113 part-time), everything placed in every run. This was measured after the choice, and here the chosen search is about one hard point worse and much better in soft. Same machine, two runs at a time, 30 s each, a run of our own outside the repository that builds the problem like `TimetableService`:

| Seed | `main` | Own move, late acceptance 10 (chosen) | Own move, 50 | Own move, 200 |
| --- | --- | --- | --- | --- |
| 0 | -9 / -677 | -10 / -291 | -10 / -235 | -10 / -286 |
| 1 | -9 / -613 | -10 / -286 | -9 / -262 | -9 / -291 |
| 2 | -10 / -805 | -10 / -277 | -10 / -237 | -9 / -294 |

On the server (`plan_sample`, 60 s, the default seed) it is -11hard/-236soft against -9hard/-303soft of `main`; the chosen search gave the same score twice, so it had settled there. All hard points are R10 and R11 of the two teachers with fewer free blocks than part-time sessions (#531), and how many blocks they have depends on where the weekly classes go. The likely cause is that a short memory rarely leaves such a placement again. One point is also the spread between the seeds of `main`, and three seeds do not settle it. The choice stays, because it is far ahead on the whole university, which the rule of the ticket measures. The search that keeps both was found in #852 ([the next entry](#the-hard-points-of-part-time-classes)).

Not tried: tabu search, simulated annealing, great deluge and an acceptance shorter than 10. The screening is one seed per variant, so it is enough to choose between variants this far apart, not to rank close ones.

**Against the official timetable.** `OfficialScoreRun 300` with `-Dseed=0` and the chosen search, pinned to one physical core; the builds and tests of this change ran on the other core meanwhile. Both sides with the count of #528:

| Rule | Spec | Official: matches / score | Generated: matches / score | Generated - official (matches) |
| --- | --- | --- | --- | --- |
| class-start | R1 | 83 / -83hard | 0 / 0 | -83 |
| lunch-break | R5 | 17 / -17hard | 0 / 0 | -17 |
| max-daily-hours | R6 | 98 / -189hard | 13 / -17hard | -85 |
| room-conflict | R10 | 554 / -554hard | 0 / 0 | -554 |
| teacher-conflict | R10 | 871 / -871hard | 0 / 0 | -871 |
| student-group-conflict | R10 | 19 / -19hard | 0 / 0 | -19 |
| room-type | R12 | 290 / -290hard | 0 / 0 | -290 |
| lectures-only-day | R7 | 316 / -6320soft | 41 / -820soft | -275 |
| sport-last | R8 | 0 / 0 | 0 / 0 | 0 |
| teacher-gaps | R13 | 148 / -346soft | 12 / -25soft | -136 |
| student-gaps | R13 | 204 / -844soft | 34 / -152soft | -170 |
| **Total** | | **-2023hard / -7510soft** | **-17hard / -997soft** | |
| Teacher gap hours | R13 | 346 | 25 | -321 |
| Subgroup gap hours | R13 | 422 | 76 | -346 |

This is the first generated timetable of the whole university with fewer gaps than the official one after 300 s. The caveats of #89 at the end of this file still apply: they make the official gaps look smaller, not larger.

**What this makes old.** The curve of #596 and the time it recommends (1800 s) were measured with the search before this change, and so was the generated side of the comparison of #528. The curve and the time were measured again in [the entry of #853](#whole-university-over-time-with-the-new-search).

### The hard points of part-time classes

#852, 2026-12-29. **Result: a variant fulfils every point of the rule and is in `solverConfig.xml`.** The ten seeds confirm that the search of #597 loses hard points with part-time classes (1.3 on average); one more move of our own, `planning/control/moves/FreeBlockMoveFactory`, wins them back and more. No rule, level, weight or limit changed.

**The best possible hard score of this sample is -8.** Each part-time session needs a 3-hour block in which its teacher is free. И. Иванова has 32 sessions and 25 free blocks, Г. Копчев 35 sessions and 34 blocks, both counted before any weekly class is placed (`PartTimeCapacityTest`). Each session too many (7 + 1) either shares a block with another class of the teacher (R10) or stands in a blocked time (R11), and both cost at least one point. Every block of Копчев that a weekly class takes in the first term week (14 to 19 September) costs one more.

**How it was measured.** `SampleSolveRun` has the new option `-Dpart-time=true`: it adds the part-time classes of the file, built as on the server (period 2026-08-31 to 2026-09-19, 2026-09-07 free, term start 2026-09-14, absences of the teachers), and prints the number of classes and the teachers with too few blocks. Two runs at a time, each pinned to its own physical core, the server stopped and no build running. Machine: Intel Xeon 6975P-C, 2 physical cores with 2 threads each, 15 GB, Linux 7.0.0-1021-aws, Java 21.0.13. On this machine the threads of one core are 0 and 2, and 1 and 3 (`lscpu -e` shows it), so `taskset -c 0,2` and `taskset -c 1,3`. Repeat with

```bash
cd timetable-app
taskset -c 0,2 java -Dpart-time=true -Dseed=5 -cp "target/test-classes:target/classes:target/quarkus-app/lib/main/*" \
  bg.tuvarna.timetable.planning.control.SampleSolveRun 60
```

For another search, put a folder with its own `solverConfig.xml` first on the classpath: the one before #597 has an empty `<localSearch/>`, the one of #597 is this file without `FreeBlockMoveFactory`.

**Decision, seeds 5 to 14, 60 s**, 364 classes (251 weekly, 113 part-time), hard / soft. The first two columns ran together, the third directly after them:

| Seed | Before #597 | Search of #597 | Chosen: #597 and the new move |
| --- | --- | --- | --- |
| 5 | -9 / -370 | -10 / -239 | -8 / -299 |
| 6 | -9 / -317 | -11 / -222 | -8 / -339 |
| 7 | -10 / -319 | -10 / -274 | -8 / -307 |
| 8 | -8 / -403 | -10 / -283 | -9 / -286 |
| 9 | -10 / -323 | -11 / -252 | -8 / -345 |
| 10 | -10 / -300 | -10 / -265 | -8 / -281 |
| 11 | -9 / -396 | -11 / -244 | -8 / -307 |
| 12 | -9 / -364 | -10 / -277 | -9 / -258 |
| 13 | -8 / -455 | -10 / -277 | -8 / -267 |
| 14 | -9 / -475 | -11 / -265 | -9 / -275 |
| **Mean hard** | -9.10 | -10.40 | -8.30 |
| **Mean soft** | -372 | -260 | -296 |
| Unplaced classes, all runs | 0 | 0 | 0 |
| Score calculations per second, median | 22651 | 20040 | 19218 |

The chosen search reaches the bound of -8 in 7 of 10 runs. The search of #597 leaves Копчев with 31 or 32 free blocks, the chosen one with 33 or 34; И. Иванова has 25 in every run. Its soft score is lower than that of the search of #597 (mean -296 against -260): the weekly classes that leave a block get a less good time. It is still better than before #597, and a hard point counts first.

**Why the short memory loses points.** To give Копчев another block, a weekly class must first leave it. That step only costs: the class leaves a good place and the block is still empty. Late acceptance over 400 steps accepts such a detour, over 10 steps rarely. The new move does both at once: a part-time class that clashes goes to another block, and up to two weekly classes that stand there get another free time and room. It never takes a pinned class and only uses the candidate times and rooms of a class (`FreeBlockMoveFactoryTest`). Without part-time classes it offers no moves.

**Screening, seeds 0 to 4, 60 s**, hard / soft; other seeds than those of the decision:

| Variant | 0 | 1 | 2 | 3 | 4 | Mean |
| --- | --- | --- | --- | --- | --- | --- |
| #597 with late acceptance 50 instead of 10 | -10 / -223 | -9 / -242 | -10 / -225 | -9 / -268 | -10 / -246 | -9.6 / -241 |
| #597 and the new move, weight 0.2 (chosen) | -8 / -263 | -9 / -277 | -8 / -304 | -9 / -267 | -8 / -343 | -8.4 / -291 |
| #597 and the new move, weight 1 | -8 / -284 | -9 / -278 | -8 / -325 | -8 / -274 | -9 / -313 | -8.4 / -295 |

Both weights have the same mean hard score; 0.2 was chosen because it makes more score calculations per second and changes the search of #597 least. Late acceptance 50 ran last, after the choice, for comparison. Late acceptance 200 was not repeated at 60 s; its 30 s runs are in the entry of #597.

**Whole university, 300 s**, 2437 weekly classes and no part-time ones, both searches at the same time for each seed:

| Seed | Setting | Hard | Soft | Gap hours of subgroups | Gap hours of teachers | Unplaced | Score calculations per second |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Search of #597 | -17 | -1001 | 78 | 25 | 0 | 6859 |
| 0 | Chosen | -17 | -1003 | 80 | 23 | 0 | 6760 |
| 1 | Search of #597 | -17 | -1043 | 112 | 39 | 0 | 6609 |
| 1 | Chosen | -17 | -1041 | 112 | 37 | 0 | 6723 |

The limits of the rule are 250 gap hours of subgroups for seed 0 and 232 for seed 1. The new move does nothing here, so the differences between the two searches are the spread of runs with a time limit.

**Sample without part-time classes, 60 s**, chosen search, seeds 0, 1 and 2: 0hard/-38soft, 0hard/-56soft, 0hard/-92soft, median -56 soft (limit -130), nothing unplaced.

### Days with a single class (R17)

#881, 2026-12-29. **Chosen weight: 5.** The new soft rule R17 (`single-class-day`) counts a subgroup's day on which at least one week has exactly one class. Both sides of the measurement have the search of #852 and the other weights of `SampleSolveRun`. **Soft scores before this rule cannot be compared with later ones**: the official timetable goes from -7510 to -8685 soft (235 matches of R17) without a change of any class.

`OfficialScoreRun 300` on `data/umo/zimen-export.json` (2437 weekly classes, no part-time ones). `main` is commit `6f5ebb3a` (`34e70a7c` of `main` and only the two new counts), weight 5 is commit `3c1a223e`. Seeds 0 and 1 ran at the same time, each pinned to its own physical core. Machine: AMD EPYC 9V45, 2 physical cores with 2 threads each, 16 GB, Linux 7.0.0-1024-azure, Java 21.0.13. The server was stopped and nothing was built or tested meanwhile. Repeat with (seed 1: `taskset -c 2,3` and `-Dseed=1`)

```bash
cd timetable-app
taskset -c 0,1 java -Dseed=0 -cp "target/test-classes:target/classes:target/quarkus-app/lib/main/*" \
  bg.tuvarna.timetable.planning.control.OfficialScoreRun 300
```

Days are those of a subgroup with at least one class in teaching weeks 3 and 4 together. The official data has no times for sport, so its numbers compare with the columns without sport; for the same reason its 235 matches of R17 look worse than they are. R7: score (matches).

| | Seed | Hard | Soft | Single-class days without sport | With sport | Short nights without / with sport | Gap hours of subgroups | Gap hours of teachers | R7 | Unplaced | Score calculations per second |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Official | | -2023 | -8685 (-7510 without R17) | 311 of 3127 (9.9 %) | | 4 | 422 | 346 | -6320 (316) | 98 | |
| `main` | 0 | -17 | -995 | 593 of 3147 (18.8 %) | 497 of 3187 (15.6 %) | 42 / 57 | 76 | 23 | -820 (41) | 0 | 7721 |
| `main` | 1 | -17 | -1035 | 629 of 3158 (19.9 %) | 506 of 3206 (15.8 %) | 56 / 64 | 110 | 35 | -780 (39) | 0 | 7731 |
| Weight 5 (chosen) | 0 | -17 | -1488 | 249 of 3021 (8.2 %) | 18 of 3022 (0.6 %) | 79 / 83 | 120 | 38 | -1120 (56) | 0 | 8731 |
| Weight 5 (chosen) | 1 | -17 | -1546 | 234 of 3011 (7.8 %) | 28 of 3012 (0.9 %) | 41 / 53 | 129 | 48 | -1120 (56) | 0 | 8839 |

**Why 5.** The choice of the ticket: keep 5 when it fulfils three conditions on both seeds.

| Condition | Seed 0 | Seed 1 | Fulfilled |
| --- | --- | --- | --- |
| Hard score not lower than that of `main` | -17 and -17 | -17 and -17 | yes |
| Gap hours of subgroups below the official 422 | 120 | 129 | yes |
| Single-class days without sport at most 10 % | 8.2 % | 7.8 % | yes |

So 3 and 10 were not measured. The generated timetable now has fewer single-class days than the official one, and about 130 days fewer on which subgroups come at all.

**What the rule costs.** Subgroups have 44 (seed 0) and 19 (seed 1) gap hours more than with `main`, teachers 15 and 13 more. Days with lectures only (R7) rise from 41 and 39 matches to 56 and 56. The rule itself costs -90 (18 matches) and -120 (24 matches), so the other rules together are 403 and 416 soft points worse than on `main`. All of these stay far below the official side. Short nights go from 42 to 79 with seed 0 and from 56 to 41 with seed 1 (without sport): no direction with two seeds, and far more than the official 4. [R18](#short-nights-r18) (#882) is the rule for them.

The curve of [#853](#whole-university-over-time-with-the-new-search) and the time it recommends belong to the version without this rule; they were not measured again. Two seeds show the direction, not the spread, and a time limit does not repeat exactly.

**The sample** (251 weekly classes) still reaches 0 hard after 60 s with every seed, nothing unplaced. `SampleSolveRun 60` with `-Dseed=<n>`, one seed after the other, both versions at the same time on their own physical cores:

| Seed | `main`, 60 s: hard / soft | Weight 5, 60 s: hard / soft | R17 in it: score (matches) |
| --- | --- | --- | --- |
| 0 | 0 / -38 | 0 / -433 | -265 (53) |
| 1 | 0 / -56 | 0 / -368 | -230 (46) |
| 2 | 0 / -92 | 0 / -356 | -250 (50) |

The soft score is lower because the rule counts what was not counted before; -38 and -433 do not compare. In a department's file most subgroups have few classes, so many days with one class cannot be avoided. The benchmark (`node tools/benchmark/benchmark.mjs run`, 60,000 steps) gives 0hard/-433soft, 0hard/-368soft and 0hard/-370soft for seeds 0, 1 and 2, twice the same (`thesis/data/5-benchmark-sample-*.json`); before the rule it was -62, -70 and -98.

### Short nights (R18)

#882, 2026-12-29. **The rule is needed, and its chosen weight is 5.** A short night is an evening of a subgroup that ends at 19:00 or later before a day that starts at 7:15. After #881 there are 79 of them with seed 0 and 41 with seed 1 after 300 s, without sport ([the table of #881](#days-with-a-single-class-r17)); the limit for doing without a rule was 20 with both seeds. The new soft rule R18 (`short-night`) counts each of them once per subgroup and evening. **Soft scores before this rule cannot be compared with later ones**: the official timetable goes from -8685 to -8695 soft (2 matches of R18) without a change of any class. The table counts its short nights per week (weeks 3 and 4), so there they are 4.

`OfficialScoreRun 300` on `data/umo/zimen-export.json` (2437 weekly classes, no part-time ones). `main` is commit `3e1f2ec9` (with R17), measured again on this machine because the speed is compared; weight 5 is commit `58b271f2`. Seeds 0 and 1 ran at the same time, each pinned to its own physical core. Machine: AMD EPYC 9V45, 2 physical cores with 2 threads each, 16 GB, Linux 7.0.0-1024-azure, Java 21.0.13. The server was stopped and nothing was built or tested meanwhile. Repeat with (seed 1: `taskset -c 2,3` and `-Dseed=1`)

```bash
cd timetable-app
taskset -c 0,1 java -Dseed=0 -cp "target/test-classes:target/classes:target/quarkus-app/lib/main/*" \
  bg.tuvarna.timetable.planning.control.OfficialScoreRun 300
```

Days and nights are counted as in the table of #881. R7: score (matches).

| | Seed | Hard | Soft | Short nights without / with sport | Single-class days without sport | With sport | Gap hours of subgroups | Gap hours of teachers | R7 | Unplaced | Score calculations per second |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Official | | -2023 | -8695 (-8685 without R18) | 4 | 311 of 3127 (9.9 %) | | 422 | 346 | -6320 (316) | 98 | |
| `main` | 0 | -17 | -1488 | 79 / 83 | 249 of 3021 (8.2 %) | 18 of 3022 (0.6 %) | 120 | 38 | -1120 (56) | 0 | 8573 |
| `main` | 1 | -17 | -1576 | 45 / 65 | 235 of 3011 (7.8 %) | 28 of 3013 (0.9 %) | 149 | 38 | -1120 (56) | 0 | 8640 |
| Weight 5 (chosen) | 0 | -17 | -1431 | 3 / 4 | 224 of 3006 (7.5 %) | 19 of 3006 (0.6 %) | 132 | 37 | -1020 (51) | 0 | 8688 |
| Weight 5 (chosen) | 1 | -17 | -1480 | 12 / 16 | 231 of 3014 (7.7 %) | 13 of 3015 (0.4 %) | 154 | 37 | -1040 (52) | 0 | 8548 |

**Why 5.** The choice of the ticket: keep 5 when it fulfils all conditions on both seeds.

| Condition | Seed 0 | Seed 1 | Fulfilled |
| --- | --- | --- | --- |
| Hard score not lower than that of `main` | -17 and -17 | -17 and -17 | yes |
| Gap hours of subgroups below the official 422 | 132 | 154 | yes |
| Single-class days without sport at most 10 % | 7.5 % | 7.7 % | yes |
| At most 20 short nights without sport | 3 | 12 | yes |
| At least 85 % of the score calculations per second of `main` | 101 % | 99 % | yes |

So 3 and 10 were not measured. The rule costs almost no speed, because it starts from the classes at the two ends of the day and not from whole days.

**What the rule costs.** Subgroups have 12 (seed 0) and 5 (seed 1) gap hours more than on `main`; teachers have one less. R18 itself costs -15 (3 matches) and -40 (8 matches). The other rules are not worse: days with lectures only go from 56 matches to 51 and 52. Two seeds show the direction, not the spread, and a time limit does not repeat exactly: `main` with seed 1 gave -1546 and 41 short nights in the run of #881 and -1576 and 45 here.

**The sample** (251 weekly classes) still reaches 0 hard after 60 s with every seed, nothing unplaced. `SampleSolveRun 60` with `-Dseed=<n>`, one seed after the other, both versions at the same time on their own physical cores:

| Seed | `main`, 60 s: hard / soft | Weight 5, 60 s: hard / soft | R18 in it: matches |
| --- | --- | --- | --- |
| 0 | 0 / -433 | 0 / -318 | 0 |
| 1 | 0 / -368 | 0 / -320 | 0 |
| 2 | 0 / -358 | 0 / -377 | 0 |

The median goes from -368 to -320 soft although a rule was added: the search takes another path, and the difference of 48 is smaller than the 75 points between the seeds of `main`. The benchmark (`node tools/benchmark/benchmark.mjs run`, 60,000 steps) gives 0hard/-326soft, 0hard/-324soft and 0hard/-377soft for seeds 0, 1 and 2, twice the same (`thesis/data/5-benchmark-sample-*.json`); before the rule it was -433, -368 and -370.

### Rooms in the same building (R19)

> **A record of a rule that was removed.** R19 was withdrawn on 2026-12-31 (#1003). The class, its count `BuildingChanges` and the commands below exist only in the commits named here. The current numbers are in [the entry of #1003](#without-the-rule-about-buildings-r19-withdrawn).

#885, 2026-12-30. **Level SOFT, weight 1**, the starting value and the smallest possible. The new soft rule R19 (`building-change`) counts two classes that follow each other directly in different buildings: once for each subgroup that has both and once more when the teacher is the same. **Soft scores before this rule cannot be compared with later ones**: the official timetable goes from -8695 to -9360 soft (519 matches of R19) without a change of any class.

`OfficialScoreRun 300` on `data/umo/zimen-export.json` (2437 weekly classes, no part-time ones). "Without" is commit `c1b018b2` (`main` at `b733fcce` and only the new count), weight 1 is commit `b80b06e0`. Seeds 0 and 1 ran at the same time, each pinned to its own physical core. Machine: AMD EPYC 9V45, 2 physical cores with 2 threads each, 16 GB, Linux 7.0.0-1024-azure, Java 21.0.13.1. The server was stopped and nothing was built or tested meanwhile. Repeat with (seed 1: `taskset -c 2,3` and `-Dseed=1`)

```bash
cd timetable-app
taskset -c 0,1 java -Dseed=0 -cp "target/test-classes:target/classes:target/quarkus-app/lib/main/*" \
  bg.tuvarna.timetable.planning.control.OfficialScoreRun 300
```

A *pair* is one subgroup (or teacher) and two classes on one day, the second starting in the hour in which the first ends, in at least one common week, both in a room with a building; two classes with lunch between them are no pair (`BuildingChanges`, which does not use the rule). R7: score (matches).

| | Seed | Hard | Soft | Subgroup pairs with a change | Teacher pairs with a change | Gap hours of subgroups | Gap hours of teachers | R7 | Unplaced | Score calculations per second |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Official | | -2023 | -9360 (-8695 without R19) | 540 of 1304 (41.4 %) | 125 of 592 (21.1 %) | 422 | 346 | -6320 (316) | 98 | |
| Without | 0 | -17 | -1431 | 1111 of 1615 (68.8 %) | 507 of 743 (68.2 %) | 132 | 37 | -1020 (51) | 0 | 8361 |
| Without | 1 | -17 | -1480 | 1091 of 1603 (68.1 %) | 525 of 753 (69.7 %) | 154 | 37 | -1040 (52) | 0 | 8377 |
| Weight 1 (chosen) | 0 | -17 | -1867 | 192 of 1399 (13.7 %) | 91 of 659 (13.8 %) | 138 | 83 | -1100 (55) | 0 | 7850 |
| Weight 1 (chosen) | 1 | -17 | -1670 | 216 of 1409 (15.3 %) | 89 of 637 (14.0 %) | 106 | 78 | -980 (49) | 0 | 7903 |

**Why 1.** The choice of the ticket: keep 1 when it fulfils all three conditions on both seeds, against the run without the rule and with the same seed.

| Condition | Seed 0 | Seed 1 | Fulfilled |
| --- | --- | --- | --- |
| (a) Hard score not lower | -17 and -17 | -17 and -17 | yes |
| (b) Gap hours of subgroups below the official 422 | 138 | 106 | yes |
| (c) Share of subgroups at least 10 percentage points lower | 55.1 | 52.8 | yes |
| (c) Share of teachers at least 10 percentage points lower | 54.4 | 55.7 | yes |

So weight 2 was not measured.

**Distance to the official timetable.** None is left: the share of subgroups is 27.7 and 26.1 percentage points below the official 41.4 %, that of teachers 7.3 and 7.1 below the official 21.1 %. **The numbers of teachers are weak**, because many teachers in the file are placeholders: a placeholder stands for several people, or for one who is not known yet, so its pairs say little about the way of a real person.

**What the rule costs.** Gap hours of teachers rise from 37 to 83 and 78, still far below the official 346. Those of subgroups go from 132 to 138 with seed 0 and from 154 to 106 with seed 1: no direction with two seeds. R19 itself costs -283 (274 matches) and -305 (287 matches); the other rules together are 153 soft points worse with seed 0 and 115 better with seed 1. Two seeds show the direction, not the spread, and a time limit does not repeat exactly.

**Speed.** The rule leaves 94 % of the score calculations per second with both seeds. Its first version (commit `fe87e926`) joined the classes by day and hour only and compared every class with all those in the next period: 6495 and 6692 per second, 78 and 80 %. That is below the 85 % at which the ticket asks for savings. The rule now looks up the next class of each subgroup and teacher. The first version met the same conditions at 300 s: 16.1 and 14.7 % for subgroups, 15.8 and 16.7 % for teachers, 158 and 110 gap hours of subgroups, -17 hard.

**Days of the students, from a repeat.** The single-class days and short nights of the two runs with weight 1 above were not kept, so both seeds were repeated with the same command and the same planning code (commit `6940085b`, no change of `timetable-app/src/main` since `b80b06e0`), again at the same time on their own physical cores. The machine was another, slower one: AMD EPYC 7763, 2 physical cores with 2 threads each, Linux 7.0.0-1024-azure, Java 21.0.13.1. The numbers below therefore belong together and are not a third and fourth seed of the table above.

| | Seed | Hard | Soft | Single-class days without sport | With sport | Short nights without / with sport | Subgroup pairs with a change | Teacher pairs with a change | Gap hours of subgroups | Gap hours of teachers | R7 | Unplaced | Score calculations per second |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Official | | -2023 | -9360 | 311 of 3127 (9.9 %) | | 4 | 540 of 1304 (41.4 %) | 125 of 592 (21.1 %) | 422 | 346 | -6320 (316) | 98 | |
| Weight 1, repeat | 0 | -17 | -2071 | 266 of 3015 (8.8 %) | 26 of 3018 (0.9 %) | 2 / 3 | 264 of 1384 (19.1 %) | 130 of 653 (19.9 %) | 178 | 96 | -1100 (55) | 0 | 4988 |
| Weight 1, repeat | 1 | -17 | -1904 | 256 of 3008 (8.5 %) | 22 of 3009 (0.7 %) | 0 / 0 | 298 of 1432 (20.8 %) | 136 of 653 (20.8 %) | 124 | 102 | -1020 (51) | 0 | 4989 |

Single-class days stay below the official 9.9 % and short nights below the official 4. With about 37 % fewer score calculations in the same time the changes of building go down less, but both shares are still below the official ones, by 0.3 to 1.2 percentage points for teachers. "Without" was not repeated on this machine, so the choice of the weight rests on the table above.

The prototype of the ticket saw a much smaller effect with weight 1 (43.7 % after 60 s). These runs are five times as long and have R17, R18 and another version of the rule, so the two do not compare.

**The sample** (251 weekly classes) still reaches 0 hard after 60 s with every seed, nothing unplaced. `SampleSolveRun 60` with `-Dseed=<n>`, one seed after the other, both versions at the same time on their own physical cores:

| Seed | Without, 60 s: hard / soft | Weight 1, 60 s: hard / soft | R19 in it: matches |
| --- | --- | --- | --- |
| 0 | 0 / -318 | 0 / -464 | 60 |
| 1 | 0 / -320 | 0 / -478 | 51 |
| 2 | 0 / -377 | 0 / -445 | 47 |

The soft score is 146, 158 and 68 points lower. R19 itself costs 64, 56 and 50 of them; the rest is the price of the rule in the others: R13 of subgroups (-112, -100 and -108 against -80, -60 and -112) and teachers (-38, -42 and -32 against -18, -20 and -30), R17 (-250, -260 and -235 against -220, -240 and -235), and one day with lectures only (R7, -20) with seeds 1 and 2. In a department's file there are few classes to choose from, so more changes of building cannot be avoided without a gap. The benchmark (`node tools/benchmark/benchmark.mjs run`, 60,000 steps) gives 0hard/-464soft, 0hard/-479soft and 0hard/-449soft for seeds 0, 1 and 2, twice the same (`thesis/data/5-benchmark-sample-*.json`); before the rule it was -326, -324 and -377.

### Long days of teachers (R20)

> Both sides of this entry were measured with R19, which was removed later (#1003). R20 and its weight did not change; the comparison without R19 is in [the entry of #1003](#without-the-rule-about-buildings-r19-withdrawn).

#996, 2026-12-31. **Level SOFT, weight 5** for each hour above the limit, the starting value. The new soft rule R20 (`teacher-daily-hours`) counts the academic hours above 8 (`timetable.daily-hours.teacher-limit`) of a teacher and day in the busiest week; classes at the same time count once. **Soft scores before this rule cannot be compared with later ones**: the official timetable goes from -9360 to -9365 soft (one match of R20) without a change of any class.

**8 hours is the largest value seen in the official timetable of one semester, not a rule of the university.** Nobody found a written limit; question TD1 in `docs/open-questions.md` asks for one.

`OfficialScoreRun 300` on `data/umo/zimen-export.json` (2437 weekly classes, no part-time ones). "Without" is commit `72e2839b` (`main` at `009c0db7` and only the new count), weight 5 is commit `1d2e330b`. Seeds 0 and 1 ran at the same time, each pinned to its own physical core. Machine: Intel Xeon 6975P-C, 2 physical cores with 2 threads each, 15 GB, Linux 7.0.0-1021-aws, Java 21.0.13.1. The server was stopped and nothing was built or tested meanwhile. Here the CPUs 0 and 2 share a core, and 1 and 3 (`lscpu -e`). Repeat with (seed 1: `taskset -c 1,3` and `-Dseed=1`)

```bash
cd timetable-app
taskset -c 0,2 java -Dseed=0 -cp "target/test-classes:target/classes:target/quarkus-app/lib/main/*" \
  bg.tuvarna.timetable.planning.control.OfficialScoreRun 300
```

A *teacher day* is one teacher and one day with at least one weekly class that has a time (`TeacherDays`, which does not use the rule). R7: score (matches).

| | Seed | Hard | Soft | Teacher days above 8 hours | Hours too many | Longest day | Gap hours of teachers | Gap hours of subgroups | R7 | Unplaced | Score calculations per second |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Official | | -2023 | -9365 (-9360 without R20) | 1 of 987 | 1 | 9 | 346 | 422 | -6320 (316) | 98 | |
| Without | 0 | -17 | -1968 | 59 of 1347 | 148 | 12 | 79 | 158 | -1100 (55) | 0 | 6049 |
| Without | 1 | -17 | -1784 | 63 of 1354 | 155 | 13 | 84 | 114 | -1020 (51) | 0 | 5987 |
| Weight 5 (chosen) | 0 | -17 | -2068 | 24 of 1363 | 55 | 12 | 130 | 127 | -920 (46) | 0 | 6121 |
| Weight 5 (chosen) | 1 | -17 | -2354 | 26 of 1357 | 57 | 12 | 135 | 250 | -960 (48) | 0 | 5978 |

**Why 5.** The choice of the ticket: keep 5 when it fulfils all three conditions on both seeds, against the run without the rule and with the same seed.

| Condition | Seed 0 | Seed 1 | Fulfilled |
| --- | --- | --- | --- |
| (a) Hard score not lower, every class placed | -17 and -17, 0 unplaced | -17 and -17, 0 unplaced | yes |
| (b) Gap hours of teachers below the official 346 | 130 | 135 | yes |
| (b) Gap hours of subgroups below the official 422 | 127 | 250 | yes |
| (c) Teacher days above 8 hours at most half | 24 of 59 (41 %) | 26 of 63 (41 %) | yes |

So the weights 10 and 2 were not measured.

**What the rule costs.** Gap hours of teachers rise from 79 to 130 and from 84 to 135, about 50 hours with both seeds; before, R13 packed the classes of a teacher into one long day. Those of subgroups go from 158 to 127 with seed 0 and from 114 to 250 with seed 1: no direction with two seeds, but the 250 are more than twice the value without the rule. R20 itself costs -275 (24 matches) and -285 (26 matches). The other rules together are 175 soft points better with seed 0 and 285 worse with seed 1, there mostly gaps of subgroups (R13, -500 against -228). Two seeds show the direction, not the spread, and a time limit does not repeat exactly.

**Speed.** On the whole university no cost can be seen: 101 and 100 % of the score calculations per second without the rule. On the sample it is 95 % (below).

**The one official day of 9 hours** is the Tuesday of „Ив. Грозев“ (perfokarta `umo-139cd2360fca`). The file plans 3 + 3 + 2 = 8 hours. Our import makes the last class, the exercises ТНО of Корабоводене course 3, 3 hours long because of R3, so the day has 9. Counted directly from the file, no teacher day is above 8 hours. It is a difference in the length of a class, not a long day at the university.

**The numbers of teachers are weak.** Of the 470 teachers in the file, 303 are placeholders for subjects nobody is named for („Преподавател …“). Labs and exercises without a name were given to a named teacher of the same subject by the build script (`tools/umo/build_export.py`), up to 36 hours a week. A long day of such a teacher says little about the day of a real person, and zero such days is not the goal.

**Days of the students and changes of building, from a repeat.** The single-class days, short nights and changes of building of the two runs with weight 5 above were not kept, so both seeds were repeated with the same time limit and the same planning code (commit `51b267f8`, no change of `timetable-app/src` since `1d2e330b`), again at the same time on their own physical cores and with the server stopped. The machine was another, slower one: AMD EPYC 9V74, 2 physical cores with 2 threads each, 16 GB, Linux 7.0.0-1024-azure, Java 21.0.13.1; there the CPUs 0 and 1 share a core, and 2 and 3 (`taskset -c 0,1` and `-c 2,3`). The numbers below therefore belong together and are not a third and fourth seed of the table above.

| | Seed | Hard | Soft | Single-class days without sport | With sport | Short nights without / with sport | Subgroup pairs with a change | Teacher pairs with a change |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Official | | -2023 | -9365 | 311 of 3127 (9.9 %) | | 4 | 540 of 1304 (41.4 %) | 125 of 592 (21.1 %) |
| Weight 5, repeat | 0 | -17 | -2121 | 268 of 3012 (8.9 %) | 27 of 3014 (0.9 %) | 3 / 3 | 261 of 1491 (17.5 %) | 111 of 613 (18.1 %) |
| Weight 5, repeat | 1 | -17 | -2360 | 255 of 2998 (8.5 %) | 29 of 2999 (1.0 %) | 0 / 0 | 246 of 1438 (17.1 %) | 102 of 597 (17.1 %) |

The other values of the same two runs:

| | Seed | Teacher days above 8 hours | Hours too many | Longest day | Gap hours of teachers | Gap hours of subgroups | R7 | Unplaced | Score calculations per second |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Weight 5, repeat | 0 | 25 of 1359 | 55 | 12 | 139 | 130 | -920 (46) | 0 | 5511 |
| Weight 5, repeat | 1 | 26 of 1355 | 57 | 12 | 150 | 246 | -960 (48) | 0 | 5869 |

With R20 the single-class days, the short nights and both shares of changes of building stay below the official ones. "Without" was not repeated on this machine, so the choice of the weight rests on the first table.

**The sample** (251 weekly classes, real teachers of one department) still reaches 0 hard after 60 s with every seed, nothing unplaced. `SampleSolveRun 60` with `-Dseed=<n>`, one seed after the other, both versions at the same time on their own physical cores:

| Seed | Without: hard / soft | Without: teacher days above 8 hours | Hours too many | Weight 5: hard / soft | Weight 5: teacher days above 8 hours | Hours too many |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | 0 / -464 | 13 of 97 | 32 | 0 / -515 | 3 of 100 | 8 |
| 1 | 0 / -478 | 12 of 101 | 30 | 0 / -478 | 2 of 103 | 6 |
| 2 | 0 / -446 | 10 of 103 | 30 | 0 / -497 | 2 of 98 | 6 |

The longest day has 12 hours in all six runs. The soft score is 51, 0 and 51 points lower; R20 itself costs 40, 30 and 30 of them. Here the rule leaves 95 % of the score calculations per second (21,453, 21,561 and 21,292 against 22,457, 22,783 and 22,443). The benchmark (`node tools/benchmark/benchmark.mjs run`, 60,000 steps) gives 0hard/-516soft, 0hard/-481soft and 0hard/-498soft for seeds 0, 1 and 2, twice the same (`thesis/data/5-benchmark-sample-*.json`); before the rule it was -464, -479 and -449.

### Without the rule about buildings (R19 withdrawn)

#1003, 2026-12-31. **R19 (`building-change`) is removed; these are the current numbers of the whole university at 300 s and of the sample.** The author decided that the rule makes no sense for the university. No other rule, weight, limit or solver setting changed. **Soft scores with R19 (from #885 to #1003) cannot be compared with later ones**: the official timetable goes from -9365 to -8700 soft without a change of any class.

`OfficialScoreRun 300` on `data/umo/zimen-export.json` (2437 weekly classes, no part-time ones). "With R19" is commit `9889a4b1` (`main`), "without R19" is commit `19c940d7`. "R20 off" is `19c940d7` with `Rule.Level.OFF` for `teacher-daily-hours` in `SampleSolveRun`, so that the effect of R20 is known for the rules in use now. Seeds 0 and 1 of a version ran at the same time, each pinned to its own physical core, and the versions ran one after the other. Machine: AMD EPYC 7763, 2 physical cores with 2 threads each, 16 GB, Linux 7.0.0-1024-azure, Java 21.0.13.1. The server was stopped and nothing was built or tested during the runs; documents were edited. Repeat with (seed 1: `taskset -c 2,3` and `-Dseed=1`)

```bash
cd timetable-app
taskset -c 0,1 java -Dseed=0 -cp "target/test-classes:target/classes:target/quarkus-app/lib/main/*" \
  bg.tuvarna.timetable.planning.control.OfficialScoreRun 300
```

R7: score (matches).

| | Seed | Hard | Soft | Gap hours of teachers | Gap hours of subgroups | R7 | Single-class days without sport | With sport | Short nights without / with sport | Teacher days above 8 hours | Hours too many | Longest day | Unplaced | Score calculations per second |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Official | | -2023 | -8700 | 346 | 422 | -6320 (316) | 311 of 3127 (9.9 %) | | 4 | 1 of 987 | 1 | 9 | 98 | |
| With R19 | 0 | -17 | -2267 | 154 | 146 | -920 (46) | 265 of 3011 (8.8 %) | 30 of 3013 (1.0 %) | 5 / 5 | 24 of 1340 | 55 | 12 | 0 | 4372 |
| With R19 | 1 | -17 | -2638 | 147 | 274 | -1000 (50) | 240 of 2999 (8.0 %) | 36 of 3000 (1.2 %) | 0 / 0 | 27 of 1361 | 57 | 12 | 0 | 4033 |
| **Without R19 (current)** | 0 | -17 | -1809 | 109 | 160 | -960 (48) | 232 of 2999 (7.7 %) | 27 of 3002 (0.9 %) | 0 / 0 | 24 of 1335 | 56 | 12 | 0 | 4419 |
| **Without R19 (current)** | 1 | -17 | -1796 | 101 | 155 | -940 (47) | 251 of 2994 (8.4 %) | 29 of 2997 (1.0 %) | 2 / 7 | 25 of 1332 | 57 | 12 | 0 | 4910 |
| Without R19, R20 off | 0 | -17 | -1488 | 65 | 144 | -1020 (51) | 250 of 3005 (8.3 %) | 21 of 3006 (0.7 %) | 3 / 4 | 67 of 1332 | 168 | 12 | 0 | 4681 |
| Without R19, R20 off | 1 | -17 | -1546 | 64 | 171 | -1040 (52) | 237 of 3013 (7.9 %) | 14 of 3015 (0.5 %) | 12 / 16 | 75 of 1330 | 188 | 12 | 0 | 5002 |

**What the removal brings.** Gap hours of teachers fall from 154 to 109 and from 147 to 101, by about 45 with both seeds. Those of subgroups go from 146 to 160 with seed 0 and from 274 to 155 with seed 1: no direction with two seeds. The soft score is 458 and 842 points higher; R19 itself cost 466 (441 matches) and 513 (484 matches) of them, so the other rules together are 8 points worse with seed 0 and 329 better with seed 1. The hard score, the days with a single class and the long days of teachers stay about the same. The score calculations per second are 101 and 122 % of those with the rule. How often people change building is no longer counted. Two seeds show the direction, not the spread, and a time limit does not repeat exactly.

**R20 without R19.** The conditions of #996 also hold without R19: 24 of 67 (36 %) and 25 of 75 (33 %) of the teacher days above 8 hours are left, the hard score is the same, every class is placed, and the gap hours stay below the official ones. The price is 44 and 37 more gap hours of teachers; those of subgroups go from 144 to 160 and from 171 to 155. The rule leaves 94 and 98 % of the score calculations per second. So weight 5 stays.

**The sample** (251 weekly classes) still reaches 0 hard after 60 s with every seed, nothing unplaced. `SampleSolveRun 60` with `-Dseed=<n>`, one seed after the other, both versions at the same time on their own physical cores:

| Seed | With R19: hard / soft | R19 in it: score (matches) | Without: hard / soft | Without: unplaced | Teacher days above 8 hours, with / without |
| --- | --- | --- | --- | --- | --- |
| 0 | 0 / -516 | -61 (55) | 0 / -444 | 0 | 4 of 100 / 2 of 96 |
| 1 | 0 / -481 | -60 (54) | 0 / -380 | 0 | 2 of 102 / 3 of 99 |
| 2 | 0 / -498 | -62 (57) | 0 / -405 | 0 | 2 of 98 / 3 of 101 |

The soft score is 72, 101 and 93 points higher, of which R19 itself cost 61, 60 and 62. The solver makes 28, 30 and 35 % more score calculations per second. The benchmark (`node tools/benchmark/benchmark.mjs run --no-build`, 60,000 steps, the two runs at the same time on their own physical cores) gives 0hard/-446soft, 0hard/-380soft and 0hard/-405soft for seeds 0, 1 and 2, twice the same (`thesis/data/5-benchmark-sample-*.json`); with the rule it was -516, -481 and -498.

### Whole university over time with the new search

#853, 2026-12-29, commit `05ef2539` of `main`. **Recommended time: 600 s**; it replaces the 1800 s of [#596](#whole-university-over-time). The search is the one #852 left in `solverConfig.xml`: that of #597 (change and swap moves, `NextToMoveFactory`, late acceptance 10) and `FreeBlockMoveFactory`, which offers no moves here because the data has no part-time classes. No rule, weight, limit or solver setting changed. The curve was measured before R17 ([#881](#days-with-a-single-class-r17)) and R18 ([#882](#short-nights-r18)) and has no points of these rules.

`data/umo/zimen-export.json`, 2437 weekly classes, the weights and R6 limits of `SampleSolveRun`, R13 with the count of #528. Seeds 0 and 1 ran at the same time, each pinned to its own physical core. Machine: AMD EPYC 9V45, 2 physical cores with 2 threads each, 16 GB, Linux 7.0.0-1024-azure, Java 21.0.13. The server was stopped and nothing was built or tested meanwhile. Repeat with (seed 1: `taskset -c 2,3` and `-Dseed=1`)

```bash
cd timetable-app
taskset -c 0,1 java -Dseed=0 -Dmarks=60,120,300,600,1200 \
  -cp "target/test-classes:target/classes:target/quarkus-app/lib/main/*" \
  bg.tuvarna.timetable.planning.control.SampleSolveRun 1800 ../data/umo/zimen-export.json
```

Rules: score (matches). The row of 1800 s is the block `END`.

| Seed | Seconds | Hard | Soft | Better soft than the mark before | R6 | R7 | R8 | R13 teachers | R13 subgroups | Teacher gap hours | Subgroup gap hours | Unplaced |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 60 | -17 | -1299 | | -17 (13) | -860 (43) | 0 | -123 (55) | -316 (71) | 123 | 158 | 0 |
| 0 | 120 | -17 | -1062 | 18.2 % | -17 (13) | -820 (41) | 0 | -34 (16) | -208 (45) | 34 | 104 | 0 |
| 0 | 300 | -17 | -991 | 6.7 % | -17 (13) | -820 (41) | 0 | -23 (11) | -148 (32) | 23 | 74 | 0 |
| 0 | 600 | -17 | -935 | 5.7 % | -17 (13) | -800 (40) | 0 | -19 (9) | -116 (30) | 19 | 58 | 0 |
| 0 | 1200 | -17 | -917 | 1.9 % | -17 (13) | -800 (40) | 0 | -13 (6) | -104 (26) | 13 | 52 | 0 |
| 0 | 1800 | -17 | -917 | 0.0 % | -17 (13) | -800 (40) | 0 | -13 (6) | -104 (26) | 13 | 52 | 0 |
| 1 | 60 | -17 | -1395 | | -17 (13) | -840 (42) | -20 (1) | -115 (55) | -420 (88) | 115 | 210 | 0 |
| 1 | 120 | -17 | -1119 | 19.8 % | -17 (13) | -820 (41) | 0 | -45 (23) | -254 (53) | 45 | 127 | 0 |
| 1 | 300 | -17 | -1027 | 8.2 % | -17 (13) | -780 (39) | 0 | -31 (16) | -216 (45) | 31 | 108 | 0 |
| 1 | 600 | -17 | -988 | 3.8 % | -17 (13) | -780 (39) | 0 | -20 (10) | -188 (38) | 20 | 94 | 0 |
| 1 | 1200 | -17 | -970 | 1.8 % | -17 (13) | -780 (39) | 0 | -14 (7) | -176 (35) | 14 | 88 | 0 |
| 1 | 1800 | -17 | -966 | 0.4 % | -17 (13) | -780 (39) | 0 | -12 (7) | -174 (35) | 12 | 87 | 0 |

The first placement was finished before 60 s in both runs, and nothing is unplaced at any mark. The runs made 7656 (seed 0) and 7944 (seed 1) score calculations per second.

**Why 600 s.** The rule is the one of #596: the first mark after which the next one brings no better hard score and less than 5 % better soft score in both runs. The hard score is the same at every mark, so the soft score decides:

| Mark | Next mark | Seed 0: better soft | Seed 1: better soft | Less than 5 % in both |
| --- | --- | --- | --- | --- |
| 60 | 120 | 18.2 % | 19.8 % | no |
| 120 | 300 | 6.7 % | 8.2 % | no |
| 300 | 600 | 5.7 % | 3.8 % | no |
| **600** | 1200 | 1.9 % | 1.8 % | **yes** |
| 1200 | 1800 | 0.0 % | 0.4 % | yes |

No later step brings 5 % or more again. The step from 300 to 600 s misses the limit in one run only, by 0.7 points (56 of 991 soft points), so 300 s is nearly as good. After 600 s another 20 minutes bring 18 and 22 soft points. With the old search 1800 s was too short to see the end of the curve; now the curve is almost flat after 600 s.

**Hard points left by rule.** R6 (`max-daily-hours`): 17 points in 13 matches at every mark of both runs, the 7-hour limits that cannot be kept with whole classes (#527). All other hard rules: 0 at every mark. More time does not lower the hard score.

**Gap hours against the official timetable**, both sides with the count of #528:

| | Seed 0, 600 s | Seed 1, 600 s | Seed 0, 1800 s | Seed 1, 1800 s | Official |
| --- | --- | --- | --- | --- | --- |
| Subgroup gap hours | 58 | 94 | 52 | 87 | 422 |
| Teacher gap hours | 19 | 20 | 13 | 12 | 346 |

At the recommended time subgroups have 364 and 328 gap hours fewer than in the official timetable, and teachers 327 and 326 fewer. Waiting until 1800 s saves 6 and 7 more for subgroups, and 6 and 8 for teachers. The caveats of "vs official" at the end of this file apply: overlapping classes and the missing 98 sport classes make the official gaps look smaller, not larger.

Two seeds show the direction, not the spread. A time limit does not repeat exactly, and a slower machine needs longer for the same result.

### Whole university over time

**The recommended time of this entry is replaced by [the entry of #853](#whole-university-over-time-with-the-new-search)**, which measured the curve again with the search in use. The numbers below stay as a record of the search before #597.

#596, 2026-12-29, commit `ab9969e2` (`main` at `0fb4d2a1` and the marks of `SampleSolveRun`; no rule, weight, limit or solver setting changed). `data/umo/zimen-export.json`, 2437 weekly classes, the weights and R6 limits of `SampleSolveRun`, R13 with the count of #528. Seeds 0 and 1 ran at the same time, each pinned to its own physical core (`taskset -c 0,1` and `taskset -c 2,3`). Machine: AMD EPYC 9V45, 2 physical cores with 2 threads each, 16 GB, Linux 7.0.0-1024-azure, Java 21.0.13. The server was stopped and nothing else was built. Repeat with

```bash
cd timetable-app
java -Dseed=0 -Dmarks=300,600,1200 -cp "target/test-classes:target/classes:target/quarkus-app/lib/main/*" \
  bg.tuvarna.timetable.planning.control.SampleSolveRun 1800 ../data/umo/zimen-export.json
```

`-Dmarks` prints the best timetable found up to each mark; the block `END` is the one of 1800 s. One run gives the whole curve. Rules: score (matches).

| Seed | Seconds | Hard | Soft | Better soft than the mark before | R6 | R7 | R8 | R13 teachers | R13 subgroups | Teacher gap hours | Subgroup gap hours |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 300 | -17 | -7958 | | -17 (13) | -2420 (121) | -200 (10) | -980 (330) | -4358 (702) | 980 | 2179 |
| 0 | 600 | -17 | -4823 | 39.4 % | -17 (13) | -1040 (52) | -20 (1) | -839 (277) | -2924 (551) | 839 | 1462 |
| 0 | 1200 | -17 | -2775 | 42.5 % | -17 (13) | -720 (36) | -20 (1) | -535 (206) | -1500 (316) | 535 | 750 |
| 0 | 1800 | -17 | -1950 | 29.7 % | -17 (13) | -700 (35) | -20 (1) | -410 (166) | -820 (188) | 410 | 410 |
| 1 | 300 | -17 | -7790 | | -17 (13) | -2300 (115) | -220 (11) | -964 (303) | -4306 (707) | 964 | 2153 |
| 1 | 600 | -17 | -4629 | 40.6 % | -17 (13) | -1100 (55) | -40 (2) | -779 (274) | -2710 (525) | 779 | 1355 |
| 1 | 1200 | -17 | -2601 | 43.8 % | -17 (13) | -840 (42) | -20 (1) | -547 (209) | -1194 (269) | 547 | 597 |
| 1 | 1800 | -17 | -1823 | 29.9 % | -17 (13) | -840 (42) | -20 (1) | -331 (144) | -632 (150) | 331 | 316 |

Nothing is unplaced at any mark.

**Recommended time: 1800 s**, with the search before #597. The rule: the first mark after which the next one brings no better hard score and less than 5 % better soft score in both runs. No mark fulfils it: the hard score never changes, but the soft score is still about 30 % better at 1800 s than at 1200 s. So 1800 s is the longest time measured, not the time after which waiting stops helping; between 1200 and 1800 s a run still gained about 80 soft points a minute. Where the curve ends is not known.

**Hard points left.** R6 (`max-daily-hours`): 17 points in 13 matches at every mark of both runs. All other hard rules: 0 at every mark. More time after 300 s does not lower the hard score; the 7-hour limits behind these points are the subject of #527.

**Gap hours against the official timetable.** The official 342 (subgroups) and 302 (teachers) were counted before #528; with the count used here the same official timetable has 422 and 346.

| After 1800 s | Seed 0 | Seed 1 | Official, old count | Official, count of #528 |
| --- | --- | --- | --- | --- |
| Subgroup gap hours | 410 | 316 | 342 | 422 |
| Teacher gap hours | 410 | 331 | 302 | 346 |

After 1800 s 410 and 316 gap hours of subgroups are left: 68 more and 26 fewer than the official 342. The fair comparison is with 422, because both sides are then counted in the same way: 12 and 106 fewer. After 300 s there were still about five times as many as in the official timetable (2179 and 2153). Teachers wait 64 hours more (seed 0) and 15 hours less (seed 1) than the official 346.

The caveats of "vs official" at the end of this file apply: the official gaps are low partly because overlapping classes add no gap, and its 98 sport classes are missing, so their gaps are not counted. Two seeds show the direction, not the spread; a time limit does not repeat exactly, and a slower machine needs longer for the same result.

### Idle hours counted per week (R13), and against the official timetable

#528, 2026-12-29, commit `81e46f79`. R13 now counts the idle hours of the week that has the most of them. Before, all classes of a day were put together: a gap only in odd or only in even weeks was missed, and classes that never meet in one week could count as a gap. For a subgroup, a joined class counts only up to the end of the subgroup's own term.

**The soft scores and gap hours of all entries before this change are not comparable with those after it**: the same timetable gets another number. That holds for every older entry of this file, also where it is quoted elsewhere. Hard scores are not affected.

`OfficialScoreRun 300` with `-Dseed=0` on `data/umo/zimen-export.json` (2437 weekly classes), once for `main` (`a0880c70`) and once for this change, at the same time, each pinned to its own physical core (`taskset -c 0,1` and `taskset -c 2,3`). Machine: AMD EPYC 9V45, 2 physical cores with 2 threads each, 16 GB, Linux 7.0.0-1024-azure, Java 21.0.13. The server was stopped. Repeat with `cd timetable-app; java -Dseed=0 -cp "target/test-classes:target/classes:target/quarkus-app/lib/main/*" bg.tuvarna.timetable.planning.control.OfficialScoreRun 300`.

| | Official, old count | Official, new count | Generated by `main`, old count | The same timetable, new count | Generated with this change, new count |
| --- | --- | --- | --- | --- | --- |
| Hard / soft | -2023 / -7306 | -2023 / -7510 | -17 / -8268 | -17 / -8799 | -17 / -8725 |
| Teacher gap hours | 302 | 346 | 980 | 1129 | 1007 |
| Subgroup gap hours | 342 | 422 | 2154 | 2345 | 2369 |

The lower soft score (-8725 against -8268) comes from gaps that were not seen before, not from a worse timetable: with the same count `main` has -8799. The teachers wait 122 hours less; the subgroups wait 24 hours more. This is one run of each side, and the soft score of one seed differed by up to 553 between runs with a time limit (#591), so it shows that the result is not worse, not that it is better.

Generated against official, both with the new count:

| Rule | Spec | Official: matches / score | Generated: matches / score | Generated - official (matches) |
| --- | --- | --- | --- | --- |
| class-start | R1 | 83 / -83hard | 0 / 0 | -83 |
| lunch-break | R5 | 17 / -17hard | 0 / 0 | -17 |
| max-daily-hours | R6 | 98 / -189hard | 13 / -17hard | -85 |
| room-conflict | R10 | 554 / -554hard | 0 / 0 | -554 |
| teacher-conflict | R10 | 871 / -871hard | 0 / 0 | -871 |
| student-group-conflict | R10 | 19 / -19hard | 0 / 0 | -19 |
| room-type | R12 | 290 / -290hard | 0 / 0 | -290 |
| lectures-only-day | R7 | 316 / -6320soft | 136 / -2720soft | -180 |
| sport-last | R8 | 0 / 0 | 13 / -260soft | +13 |
| teacher-gaps | R13 | 148 / -346soft | 333 / -1007soft | +185 |
| student-gaps | R13 | 204 / -844soft | 744 / -4738soft | +540 |
| **Total** | | **-2023hard / -7510soft** | **-17hard / -8725soft** | |
| Teacher gap hours | R13 | 346 | 1007 | +661 |
| Subgroup gap hours | R13 | 422 | 2369 | +1947 |

The official side has 316 matches of R7 and not 318 as in #591; `main` gives 316 too, so this does not come from R13. The caveats of #89 below about the official side still apply.

The sample, `node tools/benchmark/benchmark.mjs run` (60,000 steps), `main` and this change in turn, twice, on the same machine; the scores were the same both times:

| Seed | `main`: hard / soft (old count) | This change: hard / soft (new count) |
| --- | --- | --- |
| 0 | 0 / -1644 | 0 / -1390 |
| 1 | 0 / -1678 | -1 / -1468 |
| 2 | 0 / -1900 | 0 / -1554 |
| Median | 0 / -1678 | 0 / -1468 |
| Score calculations per second, median | 42178 and 42407 | 45313 and 46099 (107 % and 109 %) |

With nine more seeds (3 to 11) the median hard is 0 on both sides; `main` ends at -1 hard with one of the twelve seeds (3), this change with three (1, 9, 11). 60,000 steps are close to the least that reaches 0 hard on the sample, so single seeds can end one point short. The point of seed 1 is one match of `teacher-unavailable` (R11).

The goal of the sample is 0 hard after 60 s, and it holds: `SampleSolveRun 60` on commit `8e62639e` with `-Dseed=0`, `1`, `2` gives 0hard/-138soft, 0hard/-124soft and 0hard/-142soft, nothing unplaced. Machine: AMD EPYC 9V74, 2 physical cores with 2 threads each, Linux 7.0.0-1024-azure, Java 21.0.13; seeds 0 and 1 at the same time, then seed 2, each pinned to its own physical core. The benchmark, run twice on the same machine, repeats the scores of the table; both files are in `thesis/data/5-benchmark-sample-*.json`.

### Whole university on the version with #526, 300 s, seeds 0-2, and against the official timetable

The soft scores and gap hours here use the old count of R13; the newer comparison is in the entry above (#528).

#591, 2026-12-28, commit `fe56c56` of `main` (contains #526 and #542; still 2437 weekly classes). `SampleSolveRun 300 data/umo/zimen-export.json` with `-Dseed=0`, `1`, `2` and `OfficialScoreRun 300` with `-Dseed=0`, the weights and R6 limits of `application.properties` and the runner. Machine: AMD EPYC 9V74, 2 physical cores with 2 threads each, 16 GB, Linux 7.0.0-1024-azure, Java 21.0.13. The four runs went **two at a time, each pinned to its own physical core** (`taskset -c 0,1` and `taskset -c 2,3`): first seeds 0 and 1, then seed 2 and `OfficialScoreRun`. The server was stopped. All four runs are listed.

| Run | Hard / soft | R6: score (matches) | R7 | R8 | R13 teachers | R13 subgroups |
| --- | --- | --- | --- | --- | --- | --- |
| Seed 0 | -17 / -8948 | -17 (13) | -2940 (147) | -440 (22) | -930 (310) | -4638 (756) |
| Seed 1 | -17 / -9017 | -17 (13) | -2840 (142) | -520 (26) | -909 (298) | -4748 (801) |
| Seed 2 | -17 / -8741 | -17 (13) | -2660 (133) | -440 (22) | -1019 (334) | -4622 (757) |
| Median | -17 / -8948 | -17 (13) | | | | |
| Min-max spread | hard 0, soft -9017..-8741 (276) | 0 | | | | |
| `OfficialScoreRun`, seed 0 | -17 / -8395 | -17 (13) | -2920 (146) | -260 (13) | -959 (315) | -4256 (685) |

Against the list runs of #220 (median -28 / -17439, 24 hard matches): 11 hard points and 11 matches fewer, and about half the soft penalty. No run is worse than any run of #220. The three seeds are a little worse in soft than the single run of #526 (-8612), with the same hard score. #220 ran on another machine, one run at a time with 4 CPUs, so the size of the difference is not only the code; the same-machine comparison is the one of #526 above.

A time limit does not repeat exactly: seed 0 gave -8612 (#526), -8948 and -8395 soft here. This spread of one seed (553) is larger than the one between the seeds. The hard score was the same in every run: all 17 points are R6, and no room, teacher or group conflict is left. Whether fewer than 17 are possible is not shown here (#527).

Generated against official, from the one `OfficialScoreRun` above (the official side is the same as in #89):

| Rule | Spec | Official: matches / score | Generated: matches / score | Generated - official (matches) |
| --- | --- | --- | --- | --- |
| class-start | R1 | 83 / -83hard | 0 / 0 | -83 |
| lunch-break | R5 | 17 / -17hard | 0 / 0 | -17 |
| max-daily-hours | R6 | 98 / -189hard | 13 / -17hard | -85 |
| room-conflict | R10 | 554 / -554hard | 0 / 0 | -554 |
| teacher-conflict | R10 | 871 / -871hard | 0 / 0 | -871 |
| student-group-conflict | R10 | 19 / -19hard | 0 / 0 | -19 |
| room-type | R12 | 290 / -290hard | 0 / 0 | -290 |
| lectures-only-day | R7 | 318 / -6360soft | 146 / -2920soft | -172 |
| sport-last | R8 | 0 / 0 | 13 / -260soft | +13 |
| teacher-gaps | R13 | 132 / -302soft | 315 / -959soft | +183 |
| student-gaps | R13 | 173 / -684soft | 685 / -4256soft | +512 |
| **Total** | | **-2023hard / -7346soft** | **-17hard / -8395soft** | |
| Teacher gap hours | R13 | 302 | 959 | +657 |
| Subgroup gap hours | R13 | 342 | 2128 | +1786 |

The generated timetable now also has fewer days with lectures only (R7) than the official one. It still has more gaps, about three times the teacher hours and six times the subgroup hours. The caveats of the next entry about the official side still apply.

The sample on the same machine, `node tools/benchmark/benchmark.mjs run` twice: 0hard and -1644, -1678, -1900 soft for seeds 0, 1 and 2 in both runs, 4.9 to 5.8 s per seed (`thesis/data/5-benchmark-sample-*.json`).

### vs official: the planning office's timetable scored with our rules

The generated side was measured before #526, and both sides with the old count of R13; the comparison that counts now is the one of #528 above.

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
