package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.commons.control.SaveLock;
import bg.tuvarna.timetable.planning.entity.Availability;
import bg.tuvarna.timetable.planning.entity.AvailabilitySlot;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.Teacher;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;
import java.time.DayOfWeek;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Collectors;

/** The availability staff entered per teacher name (F6). */
@ApplicationScoped
public class AvailabilityStore {

  private static final Comparator<AvailabilitySlot> ORDER =
      Comparator.comparing(AvailabilitySlot::day).thenComparingInt(AvailabilitySlot::hour);

  private final TeacherAvailabilityRepository repository;
  private final SaveLock lock;

  public AvailabilityStore(TeacherAvailabilityRepository repository, SaveLock lock) {
    this.repository = repository;
    this.lock = lock;
  }

  /** Every entry, by teacher name, sorted by name, day and hour. */
  @Transactional
  public Map<String, List<AvailabilitySlot>> all() {
    return repository.listAll().stream()
        .collect(
            Collectors.groupingBy(
                row -> row.teacherName,
                TreeMap::new,
                Collectors.collectingAndThen(
                    Collectors.mapping(AvailabilityStore::slot, Collectors.toList()),
                    slots -> slots.stream().sorted(ORDER).toList())));
  }

  /** Replaces the entries of one teacher; an empty list removes them. */
  @Transactional
  public List<AvailabilitySlot> replace(String teacherName, List<AvailabilitySlot> slots) {
    String name = teacherName.trim();
    if (name.isEmpty()) {
      throw new IllegalArgumentException("Липсва име на преподавател.");
    }
    Set<String> seen = new HashSet<>();
    for (AvailabilitySlot slot : slots) {
      if (!seen.add(slot.day() + "/" + slot.hour())) {
        throw new IllegalArgumentException(
            "Часът е въведен два пъти: " + slot.day() + ", " + slot.hour() + ". час");
      }
    }
    lock.take(SaveLock.Saved.AVAILABILITY);
    repository.delete("teacherName", name);
    repository.flush();
    slots.forEach(slot ->
        repository.persist(
            new TeacherAvailabilityRow(name, slot.day().name(), slot.hour(), slot.kind().name())));
    return slots.stream().sorted(ORDER).toList();
  }

  /** The teachers with what staff entered for them; others stay as they are. */
  public static Collection<Teacher> apply(
      Collection<Teacher> teachers, Map<String, List<AvailabilitySlot>> entries) {
    return teachers.stream().map(teacher -> apply(teacher, entries)).toList();
  }

  /** The classes with the entries of their teachers. */
  public static List<LessonSpec> applyToSpecs(
      List<LessonSpec> specs, Map<String, List<AvailabilitySlot>> entries) {
    if (entries.isEmpty()) {
      return specs;
    }
    return specs.stream()
        .map(spec ->
            entries.containsKey(spec.teacher().name())
                ? spec.withTeacher(apply(spec.teacher(), entries))
                : spec)
        .toList();
  }

  static Teacher apply(Teacher teacher, Map<String, List<AvailabilitySlot>> entries) {
    List<AvailabilitySlot> slots = entries.get(teacher.name());
    return slots == null ? teacher : teacher.withAvailability(slots);
  }

  private static AvailabilitySlot slot(TeacherAvailabilityRow row) {
    return new AvailabilitySlot(
        DayOfWeek.valueOf(row.day), row.hour, Availability.valueOf(row.kind));
  }
}
