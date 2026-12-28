package bg.tuvarna.timetable.outbox.control;

import bg.tuvarna.timetable.outbox.entity.ExamPlanningFinished;
import bg.tuvarna.timetable.outbox.entity.PlanningFinished;
import bg.tuvarna.timetable.requests.entity.RequestNumber;
import bg.tuvarna.timetable.requests.entity.TraceParent;
import io.opentelemetry.api.trace.SpanKind;
import io.opentelemetry.api.trace.Tracer;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Event;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.jboss.logging.Logger;

/**
 * Claims one pending {@code planning-finished} or {@code exam-planning-finished} event at a time
 * (ADR 0009). The row is locked with {@code FOR UPDATE SKIP LOCKED}, so a second instance skips it
 * and every event is handled once. A weekly run fires {@link PlanningFinished}, an exam run {@link
 * ExamPlanningFinished}; the exporters run in the same transaction, then the event is marked {@code
 * HANDLED}.
 */
@ApplicationScoped
public class OutboxClaimer {

  private static final Logger LOG = Logger.getLogger(OutboxClaimer.class);

  static final String CLAIM =
      "select id, event_type, timetable_id, exam_schedule_id, request_id, trace_parent"
          + " from outbox_event"
          + " where state = 'PENDING' and event_type in (?1, ?2)"
          + " order by created_at limit 1 for update skip locked";

  static final String MARK_HANDLED =
      "update outbox_event set state = 'HANDLED', handled_at = ?1 where id = ?2";

  static final String OLDEST =
      "select extract(epoch from now() - min(created_at)) from outbox_event"
          + " where state = 'PENDING' and event_type in (?1, ?2)";

  private final EntityManager em;
  private final Event<PlanningFinished> finished;
  private final Event<ExamPlanningFinished> examFinished;
  private final Tracer tracer;

  public OutboxClaimer(
      EntityManager em,
      Event<PlanningFinished> finished,
      Event<ExamPlanningFinished> examFinished,
      Tracer tracer) {
    this.em = em;
    this.finished = finished;
    this.examFinished = examFinished;
    this.tracer = tracer;
  }

  /** How long the oldest event that still waits for an export has waited; empty when none waits. */
  @Transactional
  public Optional<Duration> oldestWaiting() {
    Object seconds =
        em.createNativeQuery(OLDEST)
            .setParameter(1, PlanningFinished.TYPE)
            .setParameter(2, ExamPlanningFinished.TYPE)
            .getSingleResult();
    return seconds instanceof Number age
        ? Optional.of(Duration.ofSeconds(age.longValue()))
        : Optional.empty();
  }

  /**
   * Claims the oldest pending event no other instance holds, lets every exporter handle it and
   * marks it handled.
   *
   * @return the handled event ({@link PlanningFinished} or {@link ExamPlanningFinished}), empty
   *     when there was none to take
   */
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
    // The export runs under the number of the request that started the planning (ticket #314).
    // It continues the trace of the planning run as well (ticket #315): the export's database and
    // HTTP calls are children of this span.
    String traceParent = row[5] == null ? null : row[5].toString();
    Record event =
        RequestNumber.within(
            row[4] == null ? RequestNumber.create() : row[4].toString(),
            () ->
                TraceParent.within(
                    tracer, traceParent, "export " + row[1], SpanKind.CONSUMER, () -> handle(row)));
    em.createNativeQuery(MARK_HANDLED)
        .setParameter(1, OffsetDateTime.now(ZoneOffset.UTC))
        .setParameter(2, eventId)
        .executeUpdate();
    return Optional.of(event);
  }

  private Record handle(Object[] row) {
    UUID eventId = (UUID) row[0];
    if (ExamPlanningFinished.TYPE.equals(row[1])) {
      ExamPlanningFinished exam = new ExamPlanningFinished(eventId, (UUID) row[3]);
      LOG.infof("Export of exam schedule %s started (event %s)", exam.examScheduleId(), eventId);
      examFinished.fire(exam);
      LOG.infof("Export of exam schedule %s finished", exam.examScheduleId());
      return exam;
    }
    PlanningFinished weekly = new PlanningFinished(eventId, (UUID) row[2]);
    LOG.infof("Export of timetable %s started (event %s)", weekly.timetableId(), eventId);
    finished.fire(weekly);
    LOG.infof("Export of timetable %s finished", weekly.timetableId());
    return weekly;
  }
}
