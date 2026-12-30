package bg.tuvarna.timetable.exams.entity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.planning.entity.EditConflictException;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TransitionNotAllowedException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class ExamRunTest {

  private static final OffsetDateTime AT =
      OffsetDateTime.of(2027, 1, 20, 9, 0, 0, 0, ZoneOffset.UTC);

  private static ExamRun solved() {
    ExamRun started = ExamRun.started(UUID.randomUUID(), UUID.randomUUID(), AT, 60, 5);
    return new ExamRun(
        started.id(),
        started.sessionId(),
        RunStatus.SOLVED,
        AT,
        AT,
        60,
        5,
        0,
        "0hard/-3soft",
        null,
        PublicationState.draft(),
        0);
  }

  @Test
  void a_started_run_is_solving_with_every_exam_unassigned_and_not_public() {
    ExamRun run = ExamRun.started(UUID.randomUUID(), UUID.randomUUID(), AT, 60, 5);
    assertThat(run.status()).isEqualTo(RunStatus.SOLVING);
    assertThat(run.unassigned()).isEqualTo(5);
    assertThat(run.isPublic()).isFalse();
    assertThat(run.isCancelled()).isFalse();
    assertThatThrownBy(() -> run.with(Publication.Action.PUBLISH, "maria", AT))
        .isInstanceOf(TransitionNotAllowedException.class);
  }

  @Test
  void publishing_and_cancelling_record_who_and_when() {
    ExamRun published = solved().with(Publication.Action.PUBLISH, "maria", AT);
    assertThat(published.isPublic()).isTrue();
    assertThat(published.publication().publishedBy()).isEqualTo("maria");

    ExamRun cancelled = published.with(Publication.Action.CANCEL, "ivan", AT.plusDays(1));
    assertThat(cancelled.isPublic()).isFalse();
    assertThat(cancelled.isCancelled()).isTrue();
    assertThat(cancelled.publication().cancelledBy()).isEqualTo("ivan");
    assertThat(cancelled.score()).isEqualTo("0hard/-3soft");
  }

  @Test
  void progress_changes_only_score_and_unassigned() {
    ExamRun run = solved().withProgress("-1hard/0soft", 2);
    assertThat(run.score()).isEqualTo("-1hard/0soft");
    assertThat(run.unassigned()).isEqualTo(2);
    assertThat(run.examCount()).isEqualTo(5);
    assertThat(run.publication()).isEqualTo(PublicationState.draft());
  }

  @Test
  void the_source_stays_with_the_run() {
    UUID source = UUID.randomUUID();
    ExamRun run = solved().from(source);
    assertThat(run.sourceId()).isEqualTo(source);
    assertThat(run.withProgress(null, 2).sourceId()).isEqualTo(source);
    assertThat(run.with(Publication.Action.PUBLISH, "maria", AT).sourceId()).isEqualTo(source);
    assertThat(run.from(null).sourceId()).isNull();
  }

  @Test
  void only_a_solved_run_of_the_same_session_is_a_source() {
    ExamRun draft = solved();
    ExamRun published = draft.with(Publication.Action.PUBLISH, "maria", AT);
    for (ExamRun run :
        new ExamRun[] {draft, published, published.with(Publication.Action.CANCEL, "maria", AT)}) {
      assertThatCode(() -> run.requireSourceFor(run.sessionId())).doesNotThrowAnyException();
    }
    assertThatThrownBy(() -> draft.requireSourceFor(UUID.randomUUID()))
        .isInstanceOf(IllegalArgumentException.class);
    ExamRun solving = ExamRun.started(UUID.randomUUID(), UUID.randomUUID(), AT, 60, 5);
    assertThatThrownBy(() -> solving.requireSourceFor(solving.sessionId()))
        .isInstanceOf(EditConflictException.class);
  }

  @Test
  void only_a_solved_draft_at_the_loaded_version_may_be_edited() {
    ExamRun draft = solved();
    assertThatCode(() -> draft.requireEditable(0)).doesNotThrowAnyException();
    refusesEdit(draft, 1, "Изпитният график е променен", "версия 1, текуща 0");

    ExamRun published = draft.with(Publication.Action.PUBLISH, "maria", AT);
    refusesEdit(published, 0, "Изпитният график", "е публикуван");
    refusesEdit(published.with(Publication.Action.CANCEL, "maria", AT), 0, "е отменен");
    ExamRun solving = ExamRun.started(UUID.randomUUID(), UUID.randomUUID(), AT, 60, 5);
    refusesEdit(solving, 0, "Изпитният график", "не е завършен успешно");
  }

  private static void refusesEdit(ExamRun run, int version, String... named) {
    assertThatThrownBy(() -> run.requireEditable(version))
        .isInstanceOf(EditConflictException.class)
        .hasMessageContainingAll(named);
  }
}
