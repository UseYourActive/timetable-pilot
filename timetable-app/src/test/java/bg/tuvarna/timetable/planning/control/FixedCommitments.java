package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.LiftedCommitment;
import java.util.Set;

/** Lifted commitments without a database, for unit tests of the classes that read them. */
final class FixedCommitments {

  private FixedCommitments() {}

  /** A store that always holds these decisions and is never saved. */
  static LiftedCommitmentStore of(Set<LiftedCommitment> lifted) {
    return new LiftedCommitmentStore(null, null) {
      @Override
      public Set<LiftedCommitment> all() {
        return lifted;
      }
    };
  }

  /** A store without decisions. */
  static LiftedCommitmentStore none() {
    return of(Set.of());
  }
}
