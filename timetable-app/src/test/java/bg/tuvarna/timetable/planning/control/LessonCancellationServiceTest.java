package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL_2;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ai.timefold.solver.core.api.solver.SolverManager;
import ai.timefold.solver.core.config.solver.SolverConfig;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.datasets.entity.ImportCounts;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.planning.entity.Assignment;
import bg.tuvarna.timetable.planning.entity.CancellationsChanged;
import bg.tuvarna.timetable.planning.entity.CancelledLesson;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.DatedAbsence;
import bg.tuvarna.timetable.planning.entity.EditConflictException;
import bg.tuvarna.timetable.planning.entity.LessonCancellation;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.Substitution;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.settings.control.CalendarStore;
import bg.tuvarna.timetable.settings.control.FixedSettings;
import bg.tuvarna.timetable.settings.control.SettingsStore;
import bg.tuvarna.timetable.settings.entity.AcademicCalendar;
import bg.tuvarna.timetable.settings.entity.NonTeachingDay;
import com.fasterxml.jackson.core.JsonProcessingException;
import jakarta.enterprise.event.Event;
import java.lang.reflect.Proxy;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

/** Recording, listing and withdrawing a class that is not held on one date, without a database. */
class LessonCancellationServiceTest {

  private static final UUID DATASET = UUID.randomUUID();
  private static final LocalDate TUESDAY = LocalDate.of(2026, 9, 15);
  private static final LessonSpec MORNING = lesson().teacher(T1).subject("Алгоритми").spec();
  private static final LessonSpec EVENING = lesson().teacher(T1).subject("Мрежи").spec();

  private final SolverManager<Timetable, UUID> solvers =
      SolverManager.create(SolverConfig.createFromXmlResource("solverConfig.xml"));
  private final MemoryRuns runs = new MemoryRuns();
  private final MemoryCancellations store = new MemoryCancellations();
  private final SettingsStore settings = FixedSettings.startingOn(LocalDate.of(2026, 9, 14));
  private final TimetableService timetables = timetables();
  private final List<UUID> announced = new ArrayList<>();
  private List<NonTeachingDay> freeDays = List.of();
  private final LessonCancellationService service = service();

  @AfterEach
  void close() {
    solvers.close();
  }

  @Test
  void a_marked_class_is_stored_with_its_hour_user_and_time_and_listed() {
    UUID id = published(at(MORNING, 3, HALL.id()));

    CancelledLesson marked = service.cancel(id, MORNING.id(), TUESDAY, "maria").orElseThrow();

    assertThat(marked.applies()).isTrue();
    assertThat(marked.lesson()).isNotNull();
    LessonCancellation stored = marked.stored();
    assertThat(stored.datasetId()).isEqualTo(DATASET);
    assertThat(stored.lessonId()).isEqualTo(MORNING.id());
    assertThat(stored.date()).isEqualTo(TUESDAY);
    assertThat(stored.startHour()).isEqualTo(3);
    assertThat(stored.createdBy()).isEqualTo("maria");
    assertThat(stored.createdAt()).isBetween(now().minusMinutes(1), now().plusMinutes(1));
    assertThat(store.rows).containsOnlyKeys(stored.id());
    assertThat(service.list(id).orElseThrow())
        .singleElement()
        .satisfies(listed -> {
          assertThat(listed.stored()).isEqualTo(stored);
          assertThat(listed.applies()).isTrue();
        });
  }

  @Test
  void marking_twice_answers_the_first_record_and_other_classes_and_dates_get_their_own() {
    UUID id = published(at(MORNING, 3, HALL.id()), at(EVENING, 9, HALL.id()));
    LessonCancellation first = cancel(id, MORNING, TUESDAY, "maria");

    assertThat(cancel(id, MORNING, TUESDAY, "ivan")).isEqualTo(first);
    assertThat(store.saves).isEqualTo(1);
    assertThat(cancel(id, EVENING, TUESDAY, "ivan").id()).isNotEqualTo(first.id());
    assertThat(cancel(id, MORNING, TUESDAY.plusWeeks(1), "ivan").id()).isNotEqualTo(first.id());
    assertThat(store.rows).hasSize(3);
  }

  @Test
  void a_corrected_timetable_at_another_hour_needs_a_new_mark_that_updates_the_record() {
    LessonCancellation first =
        cancel(published(at(MORNING, 3, HALL.id())), MORNING, TUESDAY, "maria");
    UUID sameHour = published(at(MORNING, 3, HALL_2.id()));
    UUID otherHour = published(at(MORNING, 5, HALL.id()));

    assertThat(service.list(sameHour).orElseThrow())
        .singleElement()
        .matches(CancelledLesson::applies);
    assertThat(service.list(otherHour).orElseThrow())
        .singleElement()
        .satisfies(listed -> {
          assertThat(listed.applies()).isFalse();
          assertThat(listed.reason()).contains("11:15");
        });

    LessonCancellation again = cancel(otherHour, MORNING, TUESDAY, "ivan");

    assertThat(again.id()).isEqualTo(first.id());
    assertThat(again.startHour()).isEqualTo(5);
    assertThat(again.createdAt()).isEqualTo(first.createdAt());
    assertThat(again.createdBy()).isEqualTo("maria");
    assertThat(store.rows).hasSize(1);
    assertThat(service.list(otherHour).orElseThrow())
        .singleElement()
        .matches(CancelledLesson::applies);
  }

  @Test
  void only_a_published_timetable_can_be_marked() {
    UUID draft = stored(PublicationState.draft(), at(MORNING, 3, HALL.id()));

    assertThatThrownBy(() -> service.cancel(draft, MORNING.id(), TUESDAY, "maria"))
        .isInstanceOf(EditConflictException.class)
        .hasMessageContaining("не е публикуван");
    assertThat(service.cancel(UUID.randomUUID(), MORNING.id(), TUESDAY, "maria")).isEmpty();
    assertThat(store.rows).isEmpty();
  }

  @Test
  void a_class_that_is_not_held_is_refused_and_nothing_is_stored() {
    UUID id = published(at(MORNING, 3, HALL.id()));

    assertThatThrownBy(() -> service.cancel(id, "nope", TUESDAY, "maria"))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("Няма такова занятие");
    assertThatThrownBy(() -> service.cancel(id, EVENING.id(), TUESDAY, "maria"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThat(store.rows).isEmpty();
  }

  @Test
  void withdrawing_needs_the_dataset_of_the_record_but_no_published_timetable() {
    UUID id = published(at(MORNING, 3, HALL.id()));
    UUID draft = stored(PublicationState.draft());
    UUID record = cancel(id, MORNING, TUESDAY, "maria").id();
    UUID otherDataset = run(UUID.randomUUID(), PublicationState.draft());

    assertThat(service.restore(otherDataset, record)).isFalse();
    assertThat(service.restore(UUID.randomUUID(), record)).isFalse();
    assertThat(store.rows).hasSize(1);
    assertThat(service.restore(draft, record)).isTrue();
    assertThat(store.rows).isEmpty();
    assertThat(service.restore(draft, record)).isFalse();
  }

  @Test
  void every_change_is_announced_once_and_a_request_that_changes_nothing_is_not() {
    UUID id = published(at(MORNING, 3, HALL.id()));
    UUID record = cancel(id, MORNING, TUESDAY, "maria").id();
    assertThat(announced).containsExactly(DATASET);

    cancel(id, MORNING, TUESDAY, "ivan");
    service.restore(id, UUID.randomUUID());
    assertThatThrownBy(() -> service.cancel(id, "nope", TUESDAY, "maria"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThat(announced).hasSize(1);

    cancel(published(at(MORNING, 5, HALL.id())), MORNING, TUESDAY, "ivan");
    assertThat(announced).hasSize(2);
    service.restore(id, record);
    assertThat(announced).containsExactly(DATASET, DATASET, DATASET);
  }

  @Test
  void the_sheets_get_only_the_dates_that_apply_to_the_timetable() {
    UUID id = published(at(MORNING, 3, HALL.id()), at(EVENING, 9, HALL.id()));
    assertThat(dates(id)).isEmpty();
    cancel(id, MORNING, TUESDAY, "maria");
    cancel(id, MORNING, TUESDAY.plusWeeks(2), "maria");

    assertThat(dates(id))
        .containsOnly(Map.entry(MORNING.id(), Map.of(1, TUESDAY, 3, TUESDAY.plusWeeks(2))));
    assertThat(dates(stored(PublicationState.draft(), at(MORNING, 3, HALL_2.id()))))
        .isEqualTo(dates(id));
    assertThat(dates(stored(PublicationState.draft(), at(MORNING, 5, HALL.id())))).isEmpty();
    assertThat(dates(stored(PublicationState.draft(), at(EVENING, 3, HALL.id())))).isEmpty();
    Assignment wednesday = new Assignment(MORNING.id(), DayOfWeek.WEDNESDAY, 3, HALL.id(), false);
    assertThat(dates(stored(PublicationState.draft(), wednesday))).isEmpty();

    freeDays = List.of(new NonTeachingDay("Празник", TUESDAY, TUESDAY));
    assertThat(dates(id)).containsOnly(Map.entry(MORNING.id(), Map.of(3, TUESDAY.plusWeeks(2))));
  }

  private Map<String, Map<Integer, LocalDate>> dates(UUID id) {
    return service.dates(DATASET, timetables.assignments(id).orElseThrow()).byLesson();
  }

  @Test
  void only_the_line_of_an_applying_record_is_cancelled() {
    UUID id = published(at(MORNING, 3, HALL.id()), at(EVENING, 9, HALL.id()));
    cancel(id, MORNING, TUESDAY, "maria");
    cancel(id, EVENING, TUESDAY.plusWeeks(1), "maria");

    // Two classes on the 15th, both again on the 22nd, and an absence on a day without a class.
    assertThat(service.substitutions(id).orElseThrow())
        .extracting(LessonCancellationServiceTest::line)
        .containsExactly(
            "2026-09-15 3 true",
            "2026-09-15 9 false",
            "2026-09-16 - false",
            "2026-09-22 3 false",
            "2026-09-22 9 true");

    UUID corrected = published(at(MORNING, 5, HALL.id()));
    assertThat(service.substitutions(corrected).orElseThrow()).noneMatch(Substitution::cancelled);
  }

  @Test
  void an_unknown_timetable_has_neither_records_nor_substitutions() {
    assertThat(service.list(UUID.randomUUID())).isEmpty();
    assertThat(service.substitutions(UUID.randomUUID())).isEmpty();
  }

  private static String line(Substitution need) {
    var lesson = need.lesson();
    return need.date()
        + " "
        + (lesson == null ? "-" : lesson.getStartHour())
        + " "
        + need.cancelled();
  }

  private LessonCancellation cancel(UUID id, LessonSpec spec, LocalDate date, String by) {
    return service.cancel(id, spec.id(), date, by).orElseThrow().stored();
  }

  private static Assignment at(LessonSpec spec, int startHour, String room) {
    return new Assignment(spec.id(), DayOfWeek.TUESDAY, startHour, room, false);
  }

  private UUID published(Assignment... places) {
    return stored(PublicationState.draft().publish("planner", now()), places);
  }

  private UUID stored(PublicationState publication, Assignment... places) {
    UUID id = run(DATASET, publication);
    try {
      runs.solutions.put(id, Fixtures.mapper().writeValueAsString(places));
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
    return id;
  }

  private UUID run(UUID dataset, @Nullable PublicationState publication) {
    UUID id = UUID.randomUUID();
    runs.create(
        new TimetableRun(
            id, dataset, RunStatus.SOLVED, now(), now(), 1, 2, 0, null, null, publication));
    return id;
  }

  private static OffsetDateTime now() {
    return OffsetDateTime.now(ZoneOffset.UTC);
  }

  private static DatedAbsence absent(LocalDate date) {
    return new DatedAbsence(T1.id(), date, LocalTime.MIN, LocalTime.MAX, "Комисия");
  }

  private TimetableService timetables() {
    ImportResult dataset =
        new ImportResult(
            List.of(MORNING, EVENING),
            List.of(T1),
            List.of(),
            new ImportCounts(1, 1, 2, 2, 0, 2, 0, 0),
            List.of(),
            List.of(),
            List.of(absent(TUESDAY), absent(TUESDAY.plusDays(1)), absent(TUESDAY.plusWeeks(1))),
            List.of());
    return new TimetableService(
        solvers,
        new OneDataset(DATASET, dataset),
        FixedRooms.of(List.of(HALL, HALL_2)),
        ConstraintWeights.defaults(),
        runs,
        Fixtures.mapper(),
        settings,
        DailyHours.of(DailyHoursLimits.DEFAULT),
        FixedAvailability.none(),
        FixedCommitments.none(),
        PlanningMetrics.unregistered(),
        30);
  }

  private LessonCancellationService service() {
    CalendarStore calendar =
        new CalendarStore(null, null, null) {
          @Override
          public AcademicCalendar calendar() {
            return new AcademicCalendar(freeDays);
          }
        };
    return new LessonCancellationService(timetables, runs, store, settings, calendar, changed());
  }

  /** Keeps the dataset of every fired event. */
  @SuppressWarnings("unchecked")
  private Event<CancellationsChanged> changed() {
    return (Event<CancellationsChanged>)
        Proxy.newProxyInstance(
            Event.class.getClassLoader(),
            new Class<?>[] {Event.class},
            (proxy, method, arguments) -> {
              if (!method.getName().equals("fire")) {
                throw new UnsupportedOperationException(method.getName());
              }
              announced.add(((CancellationsChanged) arguments[0]).datasetId());
              return null;
            });
  }

  /** The records in memory; one dataset is enough here. */
  private static final class MemoryCancellations extends LessonCancellationStore {
    final Map<UUID, LessonCancellation> rows = new LinkedHashMap<>();
    int saves;

    MemoryCancellations() {
      super(null);
    }

    @Override
    public List<LessonCancellation> list(UUID datasetId) {
      return new ArrayList<>(
          rows.values().stream().filter(row -> row.datasetId().equals(datasetId)).toList());
    }

    @Override
    public void save(LessonCancellation cancellation) {
      saves++;
      rows.put(cancellation.id(), cancellation);
    }

    @Override
    public boolean delete(UUID datasetId, UUID id) {
      LessonCancellation row = rows.get(id);
      return row != null && row.datasetId().equals(datasetId) && rows.remove(id) != null;
    }
  }
}
