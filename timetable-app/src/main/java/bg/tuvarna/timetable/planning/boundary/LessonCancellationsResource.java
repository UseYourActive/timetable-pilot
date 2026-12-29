package bg.tuvarna.timetable.planning.boundary;

import static bg.tuvarna.timetable.commons.boundary.Roles.ADMIN;
import static bg.tuvarna.timetable.commons.boundary.Roles.STAFF;

import bg.tuvarna.timetable.api.LessonCancellationsApi;
import bg.tuvarna.timetable.api.model.LessonCancellation;
import bg.tuvarna.timetable.api.model.LessonCancellationRequest;
import bg.tuvarna.timetable.commons.boundary.SuccessStatus;
import bg.tuvarna.timetable.planning.control.LessonCancellationService;
import bg.tuvarna.timetable.planning.entity.CancelledLesson;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.NotFoundException;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.UUID;

/** Weekly classes that are not held on one date (F2): staff record, list and withdraw them. */
public class LessonCancellationsResource implements LessonCancellationsApi {

  private static final DateTimeFormatter HH_MM = DateTimeFormatter.ofPattern("HH:mm");

  private final LessonCancellationService cancellations;
  private final SecurityIdentity identity;

  public LessonCancellationsResource(
      LessonCancellationService cancellations, SecurityIdentity identity) {
    this.cancellations = cancellations;
    this.identity = identity;
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public List<LessonCancellation> listLessonCancellations(UUID timetableId) {
    return cancellations.list(timetableId).orElseThrow(() -> noTimetable(timetableId)).stream()
        .map(LessonCancellationsResource::cancellation)
        .toList();
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public LessonCancellation cancelLesson(UUID timetableId, LessonCancellationRequest request) {
    return cancellations
        .cancel(
            timetableId,
            request.getLessonId(),
            request.getDate(),
            identity.getPrincipal().getName())
        .map(LessonCancellationsResource::cancellation)
        .orElseThrow(() -> noTimetable(timetableId));
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  @SuccessStatus(204)
  public void restoreLesson(UUID timetableId, UUID cancellationId) {
    if (!cancellations.restore(timetableId, cancellationId)) {
      throw new NotFoundException(
          "Няма разпис " + timetableId + " или отпаднало занятие " + cancellationId);
    }
  }

  static LessonCancellation cancellation(CancelledLesson cancelled) {
    var stored = cancelled.stored();
    LessonCancellation answer =
        new LessonCancellation()
            .id(stored.id())
            .lessonId(stored.lessonId())
            .date(stored.date())
            .dayLabel(TimeGrid.dayLabel(stored.date().getDayOfWeek()))
            .start(TimeGrid.hour(stored.startHour()).start().format(HH_MM))
            .groups(List.of())
            .createdAt(stored.createdAt())
            .createdBy(stored.createdBy())
            .applies(cancelled.applies())
            .reason(cancelled.reason());
    Lesson lesson = cancelled.lesson();
    if (lesson != null) {
      int lastHour = Math.min(stored.startHour() + lesson.getHours() - 1, TimeGrid.HOURS_PER_DAY);
      answer
          .end(TimeGrid.hour(lastHour).end().format(HH_MM))
          .subject(lesson.getSpec().subject())
          .typeLabel(lesson.getType().label())
          .teacherName(lesson.getTeacher().name())
          .groups(lesson.getGroups().stream().map(StudentGroup::toString).toList());
    }
    return answer;
  }

  private static NotFoundException noTimetable(UUID id) {
    return new NotFoundException("Няма разпис " + id);
  }
}
