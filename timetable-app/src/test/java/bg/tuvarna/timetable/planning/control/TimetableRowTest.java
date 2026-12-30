package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

/** A run survives the way into its row and back. */
class TimetableRowTest {

  private static final OffsetDateTime AT =
      OffsetDateTime.of(2027, 1, 20, 9, 0, 0, 0, ZoneOffset.UTC);

  @Test
  void a_finished_published_and_cancelled_run_comes_back_unchanged() {
    TimetableRun run =
        run(
            PublicationState.draft()
                .publish("maria", AT.plusHours(1))
                .cancel("ivan", AT.plusHours(2)));

    assertThat(new TimetableRow(run).toRun()).isEqualTo(run);
  }

  @Test
  void a_run_without_a_publication_comes_back_without_one() {
    TimetableRun run = run(null);

    assertThat(new TimetableRow(run).toRun()).isEqualTo(run);
  }

  private static TimetableRun run(@Nullable PublicationState publication) {
    return new TimetableRun(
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
        publication,
        0,
        UUID.randomUUID(),
        3,
        UUID.randomUUID());
  }
}
