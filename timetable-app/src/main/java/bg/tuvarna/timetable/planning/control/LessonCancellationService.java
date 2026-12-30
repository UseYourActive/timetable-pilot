package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.export.entity.CancelledDates;
import bg.tuvarna.timetable.planning.entity.CancellationsChanged;
import bg.tuvarna.timetable.planning.entity.CancelledLesson;
import bg.tuvarna.timetable.planning.entity.EditConflictException;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonCancellation;
import bg.tuvarna.timetable.planning.entity.Substitution;
import bg.tuvarna.timetable.planning.entity.TermCalendar;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.settings.control.CalendarStore;
import bg.tuvarna.timetable.settings.control.SettingsStore;
import bg.tuvarna.timetable.settings.entity.AcademicCalendar;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Event;
import jakarta.transaction.Transactional;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Records that a weekly class of the published timetable is not held on one date (F2). The
 * timetable itself, its score and its version never change.
 */
@ApplicationScoped
public class LessonCancellationService {

  private final TimetableService timetables;
  private final TimetableStore runs;
  private final LessonCancellationStore store;
  private final SettingsStore settings;
  private final CalendarStore calendar;
  private final Event<CancellationsChanged> changed;

  public LessonCancellationService(
      TimetableService timetables,
      TimetableStore runs,
      LessonCancellationStore store,
      SettingsStore settings,
      CalendarStore calendar,
      Event<CancellationsChanged> changed) {
    this.timetables = timetables;
    this.runs = runs;
    this.store = store;
    this.settings = settings;
    this.calendar = calendar;
    this.changed = changed;
  }

  /**
   * The records of the timetable's dataset by date and hour, each with whether it applies to this
   * timetable; empty when the timetable does not exist.
   */
  public Optional<List<CancelledLesson>> list(UUID timetableId) {
    return runs.find(timetableId)
        .flatMap(run ->
            lessons(timetableId)
                .map(lessons -> {
                  LocalDate termStart = settings.termStart();
                  AcademicCalendar days = calendar.calendar();
                  return store.list(run.datasetId()).stream()
                      .map(stored -> seen(stored, lessons, termStart, days))
                      .toList();
                }));
  }

  /**
   * Records that a class is not held on a date. The dataset is locked as for publishing, so the
   * class is never checked against a timetable that is being replaced, and two requests at once
   * leave one record. A record that exists is answered as it is; only its hour is updated when the
   * class now starts at another one.
   *
   * @return the record, or empty when the timetable does not exist
   * @throws EditConflictException when the timetable is not published
   * @throws IllegalArgumentException when the class is not held on the date anyway
   */
  @Transactional
  public Optional<CancelledLesson> cancel(
      UUID timetableId, String lessonId, LocalDate date, String by) {
    runs.lockDataset(timetableId);
    Optional<TimetableRun> found = runs.find(timetableId);
    if (found.isEmpty()) {
      return Optional.empty();
    }
    TimetableRun run = found.get();
    if (!run.isPublic()) {
      throw EditConflictException.notPublished();
    }
    return lessons(timetableId)
        .map(lessons -> {
          Lesson lesson =
              LessonCancellations.requireHeld(
                  lessons.get(lessonId), date, settings.termStart(), calendar.calendar());
          return new CancelledLesson(
              record(run.datasetId(), lessonId, date, lesson.getStartHour(), by), lesson, null);
        });
  }

  private LessonCancellation record(
      UUID datasetId, String lessonId, LocalDate date, int startHour, String by) {
    Optional<LessonCancellation> before =
        store.list(datasetId).stream()
            .filter(stored -> stored.lessonId().equals(lessonId) && stored.date().equals(date))
            .findFirst();
    if (before.isPresent() && before.get().startHour() == startHour) {
      return before.get();
    }
    LessonCancellation next =
        before
            .map(old ->
                new LessonCancellation(
                    old.id(),
                    datasetId,
                    lessonId,
                    date,
                    startHour,
                    old.createdAt(),
                    old.createdBy()))
            .orElseGet(() ->
                new LessonCancellation(
                    UUID.randomUUID(),
                    datasetId,
                    lessonId,
                    date,
                    startHour,
                    // As PostgreSQL stores it, so the first answer equals the later ones.
                    OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS),
                    by));
    store.save(next);
    changed.fire(new CancellationsChanged(datasetId));
    return next;
  }

  /**
   * Withdraws a record, also when the timetable is not published. The events for the export service
   * are written in the same transaction ({@link CancellationsChanged}).
   *
   * @return false when the timetable does not exist or its dataset has no such record
   */
  @Transactional
  public boolean restore(UUID timetableId, UUID cancellationId) {
    Optional<UUID> dataset =
        runs.find(timetableId)
            .map(TimetableRun::datasetId)
            .filter(id -> store.delete(id, cancellationId));
    dataset.ifPresent(id -> changed.fire(new CancellationsChanged(id)));
    return dataset.isPresent();
  }

  /**
   * The dates on which classes of a timetable are not held, for its sheets: only records that apply
   * to it, whether it is published or a draft.
   *
   * @param datasetId the dataset of the timetable
   * @param timetable the timetable with its assignments
   */
  public CancelledDates dates(UUID datasetId, Timetable timetable) {
    List<LessonCancellation> stored = store.list(datasetId);
    if (stored.isEmpty()) {
      return CancelledDates.none();
    }
    LocalDate termStart = settings.termStart();
    AcademicCalendar days = calendar.calendar();
    Map<String, Lesson> lessons = byId(timetable);
    Map<String, Map<Integer, LocalDate>> dates = new HashMap<>();
    for (LessonCancellation cancellation : stored) {
      if (seen(cancellation, lessons, termStart, days).applies()) {
        dates
            .computeIfAbsent(cancellation.lessonId(), id -> new HashMap<>())
            .put(TermCalendar.week(termStart, cancellation.date()), cancellation.date());
      }
    }
    return new CancelledDates(dates);
  }

  /**
   * {@link TimetableService#substitutions}, with the classes marked that are recorded as not held
   * on the date of the absence.
   */
  public Optional<List<Substitution>> substitutions(UUID timetableId) {
    return runs.find(timetableId)
        .flatMap(run ->
            timetables
                .substitutions(timetableId)
                .map(needs -> {
                  LocalDate termStart = settings.termStart();
                  AcademicCalendar days = calendar.calendar();
                  List<LessonCancellation> stored = store.list(run.datasetId());
                  return needs.stream()
                      .map(need -> need.withCancelled(isCancelled(need, stored, termStart, days)))
                      .toList();
                }));
  }

  private static boolean isCancelled(
      Substitution need,
      List<LessonCancellation> stored,
      LocalDate termStart,
      AcademicCalendar days) {
    Lesson lesson = need.lesson();
    return lesson != null
        && stored.stream()
            .filter(c -> c.lessonId().equals(lesson.getId()) && c.date().equals(need.date()))
            .anyMatch(c -> LessonCancellations.whyNotApplied(c, lesson, termStart, days).isEmpty());
  }

  private static CancelledLesson seen(
      LessonCancellation stored,
      Map<String, Lesson> lessons,
      LocalDate termStart,
      AcademicCalendar days) {
    Lesson lesson = lessons.get(stored.lessonId());
    return new CancelledLesson(
        stored,
        lesson,
        LessonCancellations.whyNotApplied(stored, lesson, termStart, days).orElse(null));
  }

  private Optional<Map<String, Lesson>> lessons(UUID timetableId) {
    return timetables.assignments(timetableId).map(LessonCancellationService::byId);
  }

  private static Map<String, Lesson> byId(Timetable timetable) {
    return timetable.getLessons().stream()
        .collect(Collectors.toMap(Lesson::getId, Function.identity()));
  }
}
