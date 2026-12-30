package bg.tuvarna.timetable.planning.entity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;

/** Every allowed and forbidden publication step (F2, F14; docs/architecture/flows.md). */
class PublicationTest {

  private static final OffsetDateTime AT =
      OffsetDateTime.of(2026, 9, 1, 10, 0, 0, 0, ZoneOffset.UTC);

  @ParameterizedTest
  @CsvSource({"DRAFT, PUBLISH, PUBLISHED", "PUBLISHED, CANCEL, CANCELLED"})
  void allowed_steps(Publication from, Publication.Action action, Publication to) {
    assertThat(Publication.next(from, action)).isEqualTo(to);
  }

  @ParameterizedTest
  @CsvSource({"DRAFT, CANCEL", "PUBLISHED, PUBLISH", "CANCELLED, PUBLISH", "CANCELLED, CANCEL"})
  void forbidden_steps(Publication from, Publication.Action action) {
    assertThatThrownBy(() -> Publication.next(from, action))
        .isInstanceOf(TransitionNotAllowedException.class)
        .hasMessageStartingWith("Разписът не може да бъде");
  }

  @ParameterizedTest
  @EnumSource(Publication.Action.class)
  void a_run_without_a_state_can_take_no_step(Publication.Action action) {
    assertThatThrownBy(() -> Publication.next(null, action))
        .isInstanceOf(TransitionNotAllowedException.class)
        .hasMessageContaining("не е завършен успешно");
  }

  @Test
  void publishing_and_cancelling_record_who_and_when() {
    OffsetDateTime later = AT.plusDays(3);

    PublicationState published = PublicationState.draft().publish("unknown", AT);
    PublicationState cancelled = published.cancel("someone", later);

    assertThat(published)
        .isEqualTo(new PublicationState(Publication.PUBLISHED, AT, "unknown", null, null));
    assertThat(published.isPublic()).isTrue();
    assertThat(cancelled)
        .isEqualTo(new PublicationState(Publication.CANCELLED, AT, "unknown", later, "someone"));
    assertThat(cancelled.isPublic()).isFalse();
    assertThat(PublicationState.draft().isPublic()).isFalse();
  }

  @ParameterizedTest
  @EnumSource(
      value = RunStatus.class,
      names = {"SOLVING", "FAILED"})
  void a_run_that_is_solving_or_has_failed_cannot_be_published(RunStatus status) {
    for (Publication.Action action : Publication.Action.values()) {
      assertThatThrownBy(() -> run(status, null).with(action, "unknown", AT))
          .isInstanceOf(TransitionNotAllowedException.class);
      assertThatThrownBy(() -> run(status, PublicationState.draft()).with(action, "unknown", AT))
          .isInstanceOf(TransitionNotAllowedException.class);
    }
  }

  @Test
  void a_solved_draft_run_is_published_and_keeps_everything_else() {
    TimetableRun draft = run(RunStatus.SOLVED, PublicationState.draft());

    TimetableRun published = draft.with(Publication.Action.PUBLISH, "unknown", AT);

    assertThat(published.publication())
        .isEqualTo(new PublicationState(Publication.PUBLISHED, AT, "unknown", null, null));
    assertThat(published).usingRecursiveComparison().ignoringFields("publication").isEqualTo(draft);
  }

  @Test
  void every_copy_of_a_run_keeps_the_timetable_it_replaced() {
    UUID replaced = UUID.randomUUID();
    TimetableRun run = run(RunStatus.SOLVED, PublicationState.draft()).replacing(replaced);

    TimetableRun published = run.with(Publication.Action.PUBLISH, "unknown", AT);

    assertThat(
            List.of(
                run,
                published,
                published.with(Publication.Action.CANCEL, "unknown", AT),
                run.withProgress("0hard/0soft", 1),
                run.from(UUID.randomUUID())))
        .extracting(TimetableRun::replacedTimetableId)
        .containsOnly(replaced);
    assertThat(run.replacing(null).replacedTimetableId()).isNull();
  }

  private static TimetableRun run(RunStatus status, @Nullable PublicationState publication) {
    return new TimetableRun(
        UUID.randomUUID(), UUID.randomUUID(), status, AT, null, 60, 2, 0, null, null, publication);
  }
}
