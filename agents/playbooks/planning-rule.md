# Playbook: a planning rule

Open this when a ticket adds or changes a rule of the weekly timetable or the exam schedule: a
Timefold constraint, its level or its weight. Decision records: [ADR 0008](../../docs/decisions/0008-constraints-as-strategies.md)
(one class per rule) and [ADR 0012](../../docs/decisions/0012-exam-planning-model.md) (exam solver).

## Steps
1. Find the rule in `docs/spec.md` (R1–R13) or `docs/reference/exam-findings.md` and note its number.
   A rule that is not there yet goes into the spec in the same PR.
2. Add the entry to the catalogue: `Rule` in `timetable-app/src/main/java/bg/tuvarna/timetable/planning/entity/Rule.java`
   (id, spec rule, Bulgarian description, default level) or `ExamRule` in
   `timetable-app/src/main/java/bg/tuvarna/timetable/exams/entity/ExamRule.java`. The id is kebab case,
   it is the constraint name and the configuration key at once.
3. Write one class in `timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/constraints/`
   (exams: `timetable-app/src/main/java/bg/tuvarna/timetable/exams/control/constraints/`). It implements
   `PlanningConstraint`, returns the id from `id()` and ends with `.asConstraint(id())`.
4. Penalize with weight one (`HardSoftScore.ONE_HARD` or `ONE_SOFT`, or a match weight that counts
   hours or days). The real level and weight come from `ConstraintWeights`; never put a weight in the class.
5. Register the class with one line in
   `timetable-app/src/main/resources/META-INF/services/bg.tuvarna.timetable.planning.control.PlanningConstraint`.
   Without that line the rule does not exist and `TimetableConstraintProviderTest` fails.
6. A weight other than one: add `timetable.constraints.<id>.weight=` with a comment to
   `timetable-app/src/main/resources/application.properties`.
7. Tests in `timetable-app/src/test/java/bg/tuvarna/timetable/planning/control/PlanningRulesTest.java`
   (exams: `ExamRulesTest.java` in `timetable-app/src/test/java/bg/tuvarna/timetable/exams/control/`):
   one `@Nested` class per rule, named after it (`R8_SportLast`), with a violation, no violation and the
   edge (exactly at the limit, other weeks, other group). Build lessons with `LessonMother.lesson()`.
8. Compare the score before and after on the sample at the same time limit and write both in the PR
   and in `docs/quality/Q001-solver-quality.md` (exams: `docs/quality/Q006-exam-solver-quality.md`).
   A worse score needs a reason.
9. Update the rule table in `docs/spec.md` if the level or meaning changed.

## Commands
```bash
# Only the rule tests and the provider checks (about 25 s)
./mvnw -B -ntp -o -q -Pfast -pl timetable-app test -Dtest=PlanningRulesTest,TimetableConstraintProviderTest
# Score on the sample: the server from the setup already holds the dataset
DATASET=$(curl -s -H "Authorization: Bearer $(cat .run/staff-token)" localhost:8095/api/datasets | jq -r '.[0].id')
RUN=$(curl -s -X POST -H "Authorization: Bearer $(cat .run/staff-token)" -H 'Content-Type: application/json' \
  -d "{\"datasetId\":\"$DATASET\",\"timeLimitSeconds\":60}" localhost:8095/api/timetables | jq -r .id)
END=$((SECONDS + 180))   # the loop ends when the run is SOLVED or FAILED, or after 3 minutes
until curl -s -m 10 -H "Authorization: Bearer $(cat .run/staff-token)" localhost:8095/api/timetables/$RUN | jq -e '.status != "SOLVING"' >/dev/null || [ $SECONDS -ge $END ]; do sleep 5; done
curl -s -H "Authorization: Bearer $(cat .run/staff-token)" localhost:8095/api/timetables/$RUN | jq '{status, score}'
```
The API wants the token that the setup writes to `.run/staff-token`; run the commands from the root of
the repository. `FAILED`, or still `SOLVING` after the loop, is no score: read `.run/backend.log`.
The server runs the code it was started with. To score a changed rule, stop and start it again with
`node tools/workspace/setup.mjs --stop` and `node tools/workspace/setup.mjs`. Run the comparison on
`main` first, then on the branch, on the same machine and with the same limit, and with no build
running at the same time.

Repeatable scores without the server (#52): `node tools/benchmark/benchmark.mjs run` solves the sample
with seeds 0, 1 and 2 and 60,000 local-search steps each and prints hard and soft per seed and the
median (one to three minutes after the build). The same code, seed and steps give the same score on any
machine. A pull request that changes planning code gets the comparison with `main` as one comment
from the workflow `Benchmark`.

## Example
R8, sport is the last class of the day:
`timetable-app/src/main/java/bg/tuvarna/timetable/planning/control/constraints/SportLast.java`.

```java
return factory
    .forEachIncludingUnassigned(Lesson.class)
    .filter(lesson -> SharedStreams.PLACED.test(lesson) && lesson.getType() == LessonType.SPORT)
    .join(SharedStreams.timedLessons(factory), Joiners.equal(Lesson::getDay), ...)
    .penalize(HardSoftScore.ONE_SOFT)
    .asConstraint(id());
```
Its catalogue entry is `SPORT_LAST("sport-last", "R8", ..., Level.SOFT)`, its weight
`timetable.constraints.sport-last.weight=20`, and its tests are the nested class `R8_SportLast` in
`PlanningRulesTest`. The test-only rule
`timetable-app/src/test/java/bg/tuvarna/timetable/planning/control/FridayClassesExample.java` shows
that a new rule changes no existing class.

## Known mistakes
- A comparing joiner first. Order them `equal`, `overlapping`, `lessThan`, `filtering`: Timefold builds its index
  in that order, and `lessThan` on the id in front walks through half of the classes per move (#526, `JoinerOrderTest`).
- Filtering with a new lambda where `SharedStreams` already has one (`SharedStreams.PLACED`,
  `SharedStreams.timedLessons(factory)`). Timefold shares nodes only for the same function object, so a
  copy makes every rule slower; Q001 measured this in #85.
- Starting from `forEach(Lesson.class)`: it skips a class that has a time but no room yet, so the
  construction heuristic (time first, then room; `timetable-app/src/main/resources/solverConfig.xml`)
  does not see a time-based conflict when it picks the time. Start from `SharedStreams.timedLessons(factory)`;
  only room rules wait for the room.
- A join by day and hour alone and the subgroups or teacher in the filter: every move then compares the class with
  all others of that hour. Flatten the classes to their people and join on the person (as in
  `ShortNight`); for a rule that was removed later (#885) that brought the solver from 79 to 94 % of its speed (Q001).
- Comparing lessons of different weeks: two biweekly lessons at the same time do not clash. Join
  with `getWeeks().overlaps(...)`, as `SportLast` does.
- Penalizing pairs twice: use `forEachUniquePair` or `Joiners.lessThan` on the id for symmetric rules.
- A constraint name that differs from `id()`: the provider rejects it at start.
- Forgetting the Bulgarian description: the explanation in the UI (`ViolationExplainer`) shows it.
- Scoring with different time limits or on a busy machine and calling the difference a result.

## Check
`node tools/workspace/check.mjs` runs Spotless, the compiler with NullAway, the rule's own test and
`ArchitectureTest`. It must print one line without failures before you commit.
