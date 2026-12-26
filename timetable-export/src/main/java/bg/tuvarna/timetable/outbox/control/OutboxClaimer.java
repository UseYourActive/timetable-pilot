package bg.tuvarna.timetable.outbox.control;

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
 * Claims one pending {@code planning-finished} event at a time (ADR 0009). The row is locked with
 * {@code FOR UPDATE SKIP LOCKED}, so a second instance skips it and every event is handled once.
 * The exporters run in the same transaction, then the event is marked {@code HANDLED}.
 */
@ApplicationScoped
public class OutboxClaimer {

  static final String CLAIM =
      "select id, timetable_id from outbox_event"
          + " where state = 'PENDING' and event_type = ?1"
          + " order by created_at limit 1 for update skip locked";

  static final String MARK_HANDLED =
      "update outbox_event set state = 'HANDLED', handled_at = ?1 where id = ?2";

  private final EntityManager em;
  private final Event<PlanningFinished> finished;

  public OutboxClaimer(EntityManager em, Event<PlanningFinished> finished) {
    this.em = em;
    this.finished = finished;
  }

  /**
   * Claims the oldest pending event no other instance holds, lets every exporter handle it and
   * marks it handled.
   *
   * @return the handled event, empty when there was none to take
   */
  @Transactional
  public Optional<PlanningFinished> handleNext() {
    @SuppressWarnings("unchecked")
    List<Object[]> rows =
        em.createNativeQuery(CLAIM).setParameter(1, PlanningFinished.TYPE).getResultList();
    if (rows.isEmpty()) {
      return Optional.empty();
    }
    Object[] row = rows.get(0);
    PlanningFinished event = new PlanningFinished((UUID) row[0], (UUID) row[1]);
    finished.fire(event);
    em.createNativeQuery(MARK_HANDLED)
        .setParameter(1, OffsetDateTime.now(ZoneOffset.UTC))
        .setParameter(2, event.eventId())
        .executeUpdate();
    return Optional.of(event);
  }
}
