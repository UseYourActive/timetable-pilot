package bg.tuvarna.timetable.outbox.control;

import bg.tuvarna.timetable.outbox.entity.ExamPlanningFinished;
import bg.tuvarna.timetable.outbox.entity.ExportFailures;
import bg.tuvarna.timetable.outbox.entity.PlanningFinished;
import bg.tuvarna.timetable.requests.entity.RequestNumber;
import bg.tuvarna.timetable.requests.entity.TraceParent;
import io.opentelemetry.api.trace.SpanKind;
import io.opentelemetry.api.trace.Tracer;
import io.quarkus.narayana.jta.runtime.TransactionConfiguration;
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
 * and every try of an event happens once. A weekly run fires {@link PlanningFinished}, an exam run
 * {@link ExamPlanningFinished}; the exporters run while the row is locked. Then the event is marked
 * {@code HANDLED}, or, when an exporter reported a failure, waits for its next try or is marked
 * {@code GIVEN_UP} ({@link RetryPolicy}, ticket #541).
 */
@ApplicationScoped
public class OutboxClaimer {

  private static final Logger LOG = Logger.getLogger(OutboxClaimer.class);

  // An event waits while an older one of its timetable or exam schedule is due or in work:
  // otherwise
  // the slower instance could store the classes or exams from before a move over the newer files
  // (tickets #533, #868). An older event that waits for its next try blocks nothing; that try reads
  // the newest ones.
  static final String CLAIM =
      "select e.id, e.event_type, e.timetable_id, e.exam_schedule_id, e.request_id,"
          + " e.trace_parent, e.tries from outbox_event e"
          + " where e.state = 'PENDING' and e.event_type in (?1, ?2)"
          + " and (e.next_try_at is null or e.next_try_at <= now())"
          + " and not exists (select 1 from outbox_event o"
          + " where (o.timetable_id = e.timetable_id or o.exam_schedule_id = e.exam_schedule_id)"
          + " and o.state = 'PENDING'"
          + " and o.event_type = e.event_type"
          + " and (o.next_try_at is null or o.next_try_at <= now())"
          + " and (o.created_at, o.id) < (e.created_at, e.id))"
          + " order by e.created_at, e.id limit 1 for update of e skip locked";

  static final String MARK_HANDLED =
      "update outbox_event set state = 'HANDLED', handled_at = ?1, tries = ?2,"
          + " next_try_at = null where id = ?3";

  // The clock of the database, as in CLAIM, so the clocks of several instances do not matter; not
  // now(), which is the start of this transaction: the wait begins when the try has ended.
  static final String TRY_AGAIN =
      "update outbox_event set tries = ?1,"
          + " next_try_at = clock_timestamp() + ?2 * interval '1 millisecond' where id = ?3";

  static final String GIVE_UP =
      "update outbox_event set state = 'GIVEN_UP', tries = ?1, next_try_at = null where id = ?2";

  /**
   * Seconds a try may take. A server that accepts calls but does not answer costs 30 s per
   * exporter; with the default of 60 s the claim would be rolled back and the failure not counted.
   */
  static final int TRY_TIMEOUT = 600;

  static final String OLDEST =
      "select extract(epoch from now() - min(created_at)) from outbox_event"
          + " where state = 'PENDING' and event_type in (?1, ?2)";

  private final EntityManager em;
  private final Event<PlanningFinished> finished;
  private final Event<ExamPlanningFinished> examFinished;
  private final Tracer tracer;
  private final RetryPolicy retries;

  public OutboxClaimer(
      EntityManager em,
      Event<PlanningFinished> finished,
      Event<ExamPlanningFinished> examFinished,
      Tracer tracer,
      RetryPolicy retries) {
    this.em = em;
    this.finished = finished;
    this.examFinished = examFinished;
    this.tracer = tracer;
    this.retries = retries;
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
   * Claims the oldest pending event that is due and that no other instance holds, lets every
   * exporter handle it and stores the outcome of this try.
   *
   * @return the event that was tried ({@link PlanningFinished} or {@link ExamPlanningFinished}),
   *     empty when there was none to take
   */
  @Transactional
  @TransactionConfiguration(timeout = TRY_TIMEOUT)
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
    return Optional.of(event);
  }

  /** Stores how a try ended: handled, waiting for the next try, or given up. */
  private void settle(UUID eventId, int tries, List<String> failed) {
    if (failed.isEmpty()) {
      em.createNativeQuery(MARK_HANDLED)
          .setParameter(1, OffsetDateTime.now(ZoneOffset.UTC))
          .setParameter(2, tries)
          .setParameter(3, eventId)
          .executeUpdate();
      return;
    }
    Optional<Duration> wait = retries.waitAfter(tries);
    if (wait.isPresent()) {
      em.createNativeQuery(TRY_AGAIN)
          .setParameter(1, tries)
          .setParameter(2, wait.get().toMillis())
          .setParameter(3, eventId)
          .executeUpdate();
      LOG.warnf(
          "Event %s: try %d of %d failed for %s, next try in %d s",
          eventId, tries, retries.maxTries(), failed, wait.get().toSeconds());
    } else {
      em.createNativeQuery(GIVE_UP).setParameter(1, tries).setParameter(2, eventId).executeUpdate();
      LOG.errorf("Event %s given up after %d tries, failed: %s", eventId, tries, failed);
    }
  }

  private Record handle(Object[] row) {
    UUID eventId = (UUID) row[0];
    int tries = ((Number) row[6]).intValue() + 1;
    ExportFailures failures = new ExportFailures();
    if (ExamPlanningFinished.TYPE.equals(row[1])) {
      ExamPlanningFinished exam = new ExamPlanningFinished(eventId, (UUID) row[3], failures);
      LOG.infof("Export of exam schedule %s started (event %s)", exam.examScheduleId(), eventId);
      examFinished.fire(exam);
      LOG.infof("Export of exam schedule %s finished", exam.examScheduleId());
      settle(eventId, tries, failures.formats());
      return exam;
    }
    PlanningFinished weekly = new PlanningFinished(eventId, (UUID) row[2], failures);
    LOG.infof("Export of timetable %s started (event %s)", weekly.timetableId(), eventId);
    finished.fire(weekly);
    LOG.infof("Export of timetable %s finished", weekly.timetableId());
    settle(eventId, tries, failures.formats());
    return weekly;
  }
}
