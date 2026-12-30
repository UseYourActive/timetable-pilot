package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** A run survives the way into its row and back. */
class ExamScheduleRowTest {

  private static final OffsetDateTime AT =
      OffsetDateTime.of(2027, 1, 20, 9, 0, 0, 0, ZoneOffset.UTC);

  @Test
  void a_started_run_comes_back_unchanged() {
    ExamRun run = ExamRun.started(UUID.randomUUID(), UUID.randomUUID(), AT, 60, 5);

    assertThat(new ExamScheduleRow(run).toRun()).isEqualTo(run);
    assertThat(new ExamScheduleRow(run).weeklyTimetable).isNull();
  }

  @Test
  void a_run_keeps_the_weekly_timetable_it_is_planned_around() {
    ExamRun run = ExamRun.started(UUID.randomUUID(), UUID.randomUUID(), AT, 60, 5);

    ExamScheduleRow row = new ExamScheduleRow(run, "{}");

    assertThat(row.weeklyTimetable).isEqualTo("{}");
    assertThat(row.toRun()).isEqualTo(run);
  }

  @Test
  void a_finished_published_and_cancelled_run_comes_back_unchanged() {
    PublicationState state =
        PublicationState.draft().publish("maria", AT.plusHours(1)).cancel("ivan", AT.plusHours(2));
    ExamRun run =
        new ExamRun(
            UUID.randomUUID(),
            UUID.randomUUID(),
            RunStatus.SOLVED,
            AT,
            AT.plusMinutes(1),
            60,
            5,
            1,
            "0hard/-3soft",
            "note",
            state,
            3,
            UUID.randomUUID(),
            4);

    ExamScheduleRow row = new ExamScheduleRow(run);

    assertThat(row.toRun()).isEqualTo(run);
    assertThat(row.sourceExamScheduleId).isEqualTo(run.sourceId());
    assertThat(row.movedCount).isEqualTo(4);
    assertThat(row.publishedBy).isEqualTo("maria");
    assertThat(row.cancelledBy).isEqualTo("ivan");
  }

  @Test
  void clearing_the_publication_clears_every_field_of_it() {
    PublicationState state = PublicationState.draft().publish("maria", AT).cancel("ivan", AT);
    ExamRun run =
        new ExamRun(
            UUID.randomUUID(),
            UUID.randomUUID(),
            RunStatus.SOLVED,
            AT,
            AT,
            60,
            5,
            0,
            null,
            null,
            state,
            3);
    ExamScheduleRow row = new ExamScheduleRow(run);

    row.setPublication(null);

    assertThat(row.publication).isNull();
    assertThat(row.publishedAt).isNull();
    assertThat(row.publishedBy).isNull();
    assertThat(row.cancelledAt).isNull();
    assertThat(row.cancelledBy).isNull();
    assertThat(row.toRun().publication()).isNull();
  }
}
