package bg.tuvarna.timetable.commons.control;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.persistence.EntityManager;

/**
 * Makes saves that replace a whole list run one after the other (#536). Deleting and inserting is
 * not safe for two transactions at once: the delete of the second does not see the rows the first
 * has just inserted. A save takes the lock of its list before its first statement; the second save
 * waits until the first has ended, then replaces what it stored.
 */
@ApplicationScoped
public class SaveLock {

  /** First key of our advisory locks, so they never meet a lock of another tool (Flyway). */
  static final int NAMESPACE = 536;

  /** What is replaced as a whole; each has its own lock. */
  public enum Saved {
    CALENDAR(1),
    AVAILABILITY(2),
    STUDENTS(3),
    SETTINGS(4),
    COMMITMENTS(5);

    /** Second key of the lock; fixed, so servers of two versions agree on it. */
    final int key;

    Saved(int key) {
      this.key = key;
    }
  }

  private final EntityManager em;

  public SaveLock(EntityManager em) {
    this.em = em;
  }

  /**
   * Waits for the lock; must be called inside the transaction of the save. PostgreSQL gives it back
   * at the commit or rollback.
   */
  public void take(Saved saved) {
    // From the function, not in the select list: it returns void, which Hibernate cannot map.
    em.createNativeQuery("select 1 from pg_advisory_xact_lock(?1, ?2)", Integer.class)
        .setParameter(1, NAMESPACE)
        .setParameter(2, saved.key)
        .getSingleResult();
  }
}
