package bg.tuvarna.timetable.planning.boundary;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.api.model.SolveStatus;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Regression: a feasible score ("0hard/-648soft") must map, not fail to parse. */
class StatusMappingTest {

  private static TimetableRun run(String score, int unassigned) {
    return new TimetableRun(
        UUID.randomUUID(),
        UUID.randomUUID(),
        RunStatus.SOLVED,
        OffsetDateTime.now(),
        OffsetDateTime.now(),
        60,
        251,
        unassigned,
        score,
        null);
  }

  @Test
  void feasible_score_maps_to_feasible_status() {
    var status = TimetablesResource.status(run("0hard/-648soft", 0));
    assertThat(status.getStatus()).isEqualTo(SolveStatus.SOLVED);
    assertThat(status.getHardScore()).isZero();
    assertThat(status.getSoftScore()).isEqualTo(-648);
    assertThat(status.getFeasible()).isTrue();
  }

  @Test
  void hard_violations_or_unplaced_classes_are_not_feasible() {
    assertThat(TimetablesResource.status(run("-2hard/-10soft", 0)).getFeasible()).isFalse();
    assertThat(TimetablesResource.status(run("0hard/0soft", 3)).getFeasible()).isFalse();
    assertThat(TimetablesResource.status(run("0hard/0soft", 3)).getUnassigned()).isEqualTo(3);
  }

  @Test
  void a_run_without_a_score_is_not_feasible() {
    var status = TimetablesResource.status(run(null, 251));
    assertThat(status.getScore()).isNull();
    assertThat(status.getUnassigned()).isEqualTo(251);
    assertThat(status.getFeasible()).isFalse();
  }
}
