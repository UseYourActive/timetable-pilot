package bg.tuvarna.timetable.planning.control;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;

/** Reads and writes {@link LiftedCommitmentRow}s. */
@ApplicationScoped
class LiftedCommitmentRepository
    implements PanacheRepositoryBase<LiftedCommitmentRow, LiftedCommitmentRow.Key> {}
