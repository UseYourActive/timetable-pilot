package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;

import ai.timefold.solver.core.api.score.buildin.hardmediumsoft.HardMediumSoftScore;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import bg.tuvarna.timetable.planning.control.PlanningMetrics.Kind;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;

class PlanningMetricsTest {

  private final SimpleMeterRegistry registry = new SimpleMeterRegistry();
  private final PlanningMetrics metrics = new PlanningMetrics(registry);

  private double runs(String kind, String event) {
    var counter =
        registry.find(PlanningMetrics.RUNS).tag("kind", kind).tag("event", event).counter();
    return counter == null ? 0 : counter.count();
  }

  private Timer duration(String kind, String outcome) {
    return registry
        .find(PlanningMetrics.DURATION)
        .tag("kind", kind)
        .tag("outcome", outcome)
        .timer();
  }

  private Gauge score(String kind, String level) {
    return registry.find(PlanningMetrics.SCORE).tag("kind", kind).tag("level", level).gauge();
  }

  @Test
  void countsEveryEventOfARunByKind() {
    UUID run = UUID.randomUUID();

    metrics.started(Kind.TIMETABLE, run);
    metrics.stopped(Kind.TIMETABLE, run);
    metrics.finished(Kind.TIMETABLE, run, null);
    metrics.started(Kind.EXAMS, UUID.randomUUID());

    assertThat(runs("timetable", "started")).isEqualTo(1);
    assertThat(runs("timetable", "stopped")).isEqualTo(1);
    assertThat(runs("timetable", "finished")).isEqualTo(1);
    assertThat(runs("exams", "started")).isEqualTo(1);
    assertThat(runs("exams", "finished")).isZero();
    assertThat(score("timetable", "hard")).isNull();
  }

  @Test
  void aRunAskedTwiceToStopCountsOnceAndANewStopOfItAfterItsEndCountsAgain() {
    UUID run = UUID.randomUUID();
    metrics.started(Kind.EXAMS, run);

    metrics.stopped(Kind.EXAMS, run);
    metrics.stopped(Kind.EXAMS, run);
    assertThat(runs("exams", "stopped")).isEqualTo(1);

    metrics.failed(Kind.EXAMS, run);
    metrics.stopped(Kind.EXAMS, run);
    assertThat(runs("exams", "stopped")).isEqualTo(2);

    metrics.finished(Kind.EXAMS, run, null);
    metrics.stopped(Kind.EXAMS, run);
    assertThat(runs("exams", "stopped")).isEqualTo(3);
  }

  @Test
  void measuresTheDurationFromStartToEnd() {
    UUID run = UUID.randomUUID();
    metrics.started(Kind.TIMETABLE, run);

    metrics.finished(Kind.TIMETABLE, run, HardSoftScore.of(0, -3));

    Timer timer = duration("timetable", "finished");
    assertThat(timer).isNotNull();
    assertThat(timer.count()).isEqualTo(1);
    assertThat(timer.totalTime(TimeUnit.SECONDS)).isBetween(0.0, 60.0);
  }

  @Test
  void aFailedRunIsCountedAndTimed() {
    UUID run = UUID.randomUUID();
    metrics.started(Kind.EXAMS, run);

    metrics.failed(Kind.EXAMS, run);

    assertThat(runs("exams", "failed")).isEqualTo(1);
    Timer timer = duration("exams", "failed");
    assertThat(timer).isNotNull();
    assertThat(timer.count()).isEqualTo(1);
    assertThat(timer.totalTime(TimeUnit.SECONDS)).isBetween(0.0, 60.0);
  }

  @Test
  void aRunWithoutAKnownStartHasNoDuration() {
    metrics.finished(Kind.TIMETABLE, UUID.randomUUID(), null);

    assertThat(runs("timetable", "finished")).isEqualTo(1);
    assertThat(duration("timetable", "finished")).isNull();
  }

  @Test
  void keepsTheScoreOfTheLastFinishedRunPerLevel() {
    metrics.finished(Kind.TIMETABLE, UUID.randomUUID(), HardSoftScore.of(-1, -40));
    metrics.finished(Kind.TIMETABLE, UUID.randomUUID(), HardSoftScore.of(-2, -7));

    assertThat(score("timetable", "hard").value()).isEqualTo(-2);
    assertThat(score("timetable", "soft").value()).isEqualTo(-7);
    assertThat(score("timetable", "medium")).isNull();
    assertThat(score("exams", "hard")).isNull();
  }

  @Test
  void aThreeLevelScoreHasAMediumLevel() {
    metrics.finished(Kind.EXAMS, UUID.randomUUID(), HardMediumSoftScore.of(-1, -2, -3));

    assertThat(score("exams", "hard").value()).isEqualTo(-1);
    assertThat(score("exams", "medium").value()).isEqualTo(-2);
    assertThat(score("exams", "soft").value()).isEqualTo(-3);
  }
}
