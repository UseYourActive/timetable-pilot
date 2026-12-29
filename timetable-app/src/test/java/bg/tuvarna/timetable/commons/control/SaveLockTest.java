package bg.tuvarna.timetable.commons.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.commons.control.SaveLock.Saved;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** The lock of the saves that replace a whole list, in the real database (#536). */
@QuarkusTest
@Tag("component")
class SaveLockTest {

  @Inject SaveLock lock;
  @Inject EntityManager em;

  @Test
  void a_lock_is_held_until_the_transaction_ends_and_only_for_its_own_list() {
    QuarkusTransaction.requiringNew()
        .run(() -> {
          lock.take(Saved.CALENDAR);
          assertThat(freeForAnother(Saved.CALENDAR)).isFalse();
          assertThat(freeForAnother(Saved.STUDENTS)).isTrue();
        });

    assertThat(freeForAnother(Saved.CALENDAR)).isTrue();
  }

  @Test
  void every_list_has_its_own_key() {
    assertThat(Saved.values()).extracting(saved -> saved.key).doesNotHaveDuplicates();
  }

  private boolean freeForAnother(Saved saved) {
    return QuarkusTransaction.requiringNew()
        .call(() ->
            (Boolean)
                em.createNativeQuery("select pg_try_advisory_xact_lock(?1, ?2)", Boolean.class)
                    .setParameter(1, SaveLock.NAMESPACE)
                    .setParameter(2, saved.key)
                    .getSingleResult());
  }
}
