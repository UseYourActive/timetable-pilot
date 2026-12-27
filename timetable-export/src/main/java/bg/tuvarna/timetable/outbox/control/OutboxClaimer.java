package bg.tuvarna.timetable.outbox.control;

import bg.tuvarna.timetable.outbox.entity.ExamPlanningFinished;
import bg.tuvarna.timetable.outbox.entity.PlanningFinished;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Event;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Claims one pending {@code planning-finished} or {@code exam-planning-finished} event at a time
 * (ADR 0009). The row is locked with {@code FOR UPDATE SKIP LOCKED}, so a second instance skips it
 * and every event is handled once. A weekly run fires {@link PlanningFinished}, an exam run {@link
 * ExamPlanningFinished}; the exporters run in the same transaction, then the event is marked {@code
 * HANDLED}.
 */
@ApplicationScoped
public class OutboxClaimer {

  static final String CLAIM =
      "select id, event_type, timetable_id, exam_schedule_id from outbox_event"
          + " where state = 'PENDING' and event_type in (?1, ?2)"
          + " order by created_at limit 1 for update skip locked";

  static final String MARK_HANDLED =
      "update outbox_event set state = 'HANDLED', handled_at = ?1 where id = ?2";

  static final String OLDEST =
      "select min(created_at) from outbox_event where state = 'PENDING' and event_type in (?1, ?2)";

  private final EntityManager em;
  private final Event<PlanningFinished> finished;
  private final Event<ExamPlanningFinished> examFinished;

  public OutboxClaimer(
      EntityManager em,
      Event<PlanningFinished> finished,
      Event<ExamPlanningFinished> examFinished) {
    this.em = em;
    this.finished = finished;
    this.examFinished = examFinished;
  }

  /**
   * Claims the oldest pending event no other instance holds, lets every exporter handle it and
   * marks it handled.
   *
   * @return the handled event ({@link PlanningFinished} or {@link ExamPlanningFinished}), empty
   *     when there was none to take
   */
  /** When the oldest event that still waits for an export was written; empty when none waits. */
  @Transactional
  public Optional<OffsetDateTime> oldestWaiting() {
    Object oldest =
        em.createNativeQuery(OLDEST)
            .setParameter(1, PlanningFinished.TYPE)
            .setParameter(2, ExamPlanningFinished.TYPE)
            .getSingleResult();
    if (oldest instanceof OffsetDateTime time) {
      return Optional.of(time);
    }
    if (oldest instanceof java.time.Instant instant) {
      return Optional.of(instant.atOffset(ZoneOffset.UTC));
    }
    if (oldest instanceof java.sql.Timestamp timestamp) {
      return Optional.of(timestamp.toInstant().atOffset(ZoneOffset.UTC));
    }
    return Optional.empty();
  }

  @Transactional
  public Optional<Record> handleNext() {
    @SuppressWarnings("unchecked")
    List<Object[]> rows =
        em.createNativeQuery(CLAIM)
            .setParameter(1, PlanningFinished.TYPE)
            .setParameter(2, ExamPlanningFinished.TYPE)
            .getResultList();
    if (rows.isEmpty()) {
      return Optional.empty();
    }
    Object[] row = rows.get(0);
    UUID eventId = (UUID) row[0];
    Record event;
    if (ExamPlanningFinished.TYPE.equals(row[1])) {
      ExamPlanningFinished exam = new ExamPlanningFinished(eventId, (UUID) row[3]);
      examFinished.fire(exam);
      event = exam;
    } else {
      PlanningFinished weekly = new PlanningFinished(eventId, (UUID) row[2]);
      finished.fire(weekly);
      event = weekly;
    }
    em.createNativeQuery(MARK_HANDLED)
        .setParameter(1, OffsetDateTime.now(ZoneOffset.UTC))
        .setParameter(2, eventId)
        .executeUpdate();
    return Optional.of(event);
  }
}
