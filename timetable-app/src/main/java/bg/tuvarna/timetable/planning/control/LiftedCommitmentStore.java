package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.commons.control.SaveLock;
import bg.tuvarna.timetable.datasets.entity.WeeklyCommitment;
import bg.tuvarna.timetable.planning.entity.BlockedTime;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.LiftedCommitment;
import bg.tuvarna.timetable.planning.entity.Teacher;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;
import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.Collection;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * The commitments staff decided are none („Не е заетост“, F6), by teacher name, day and hours. A
 * decision that fits no commitment of an import does nothing.
 */
@ApplicationScoped
public class LiftedCommitmentStore {

  private final LiftedCommitmentRepository repository;
  private final SaveLock lock;

  public LiftedCommitmentStore(LiftedCommitmentRepository repository, SaveLock lock) {
    this.repository = repository;
    this.lock = lock;
  }

  /** Every decision. */
  @Transactional
  public Set<LiftedCommitment> all() {
    return repository.listAll().stream()
        .map(LiftedCommitmentStore::decision)
        .collect(Collectors.toUnmodifiableSet());
  }

  /** Stores the decision or takes it back; saving the same again changes nothing. */
  @Transactional
  public void save(LiftedCommitment commitment, boolean lifted) {
    LiftedCommitmentRow.Key key =
        new LiftedCommitmentRow.Key(
            commitment.teacher(),
            commitment.day().name(),
            commitment.from().toString(),
            commitment.to().toString());
    lock.take(SaveLock.Saved.COMMITMENTS);
    if (!lifted) {
      repository.deleteById(key);
    } else if (repository.findById(key) == null) {
      repository.persist(new LiftedCommitmentRow(key));
    }
  }

  /** The teachers without the commitments that are lifted for them. */
  public static List<Teacher> apply(Collection<Teacher> teachers, Set<LiftedCommitment> lifted) {
    return teachers.stream().map(teacher -> apply(teacher, lifted)).toList();
  }

  /** The classes, their teachers without the lifted commitments. */
  public static List<LessonSpec> applyToSpecs(
      List<LessonSpec> specs, Set<LiftedCommitment> lifted) {
    if (lifted.isEmpty()) {
      return specs;
    }
    return specs.stream()
        .map(spec -> {
          Teacher teacher = apply(spec.teacher(), lifted);
          return teacher.equals(spec.teacher()) ? spec : spec.withTeacher(teacher);
        })
        .toList();
  }

  private static Teacher apply(Teacher teacher, Set<LiftedCommitment> lifted) {
    return teacher.withoutBlocks(block -> isLifted(teacher.name(), block, lifted));
  }

  private static boolean isLifted(String teacher, BlockedTime block, Set<LiftedCommitment> lifted) {
    return WeeklyCommitment.isLiftable(block.reason())
        && lifted.contains(new LiftedCommitment(teacher, block.day(), block.from(), block.to()));
  }

  private static LiftedCommitment decision(LiftedCommitmentRow row) {
    return new LiftedCommitment(
        row.teacherName,
        DayOfWeek.valueOf(row.day),
        LocalTime.parse(row.startTime),
        LocalTime.parse(row.endTime));
  }
}
