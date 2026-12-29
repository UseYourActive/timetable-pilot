package bg.tuvarna.timetable.datasets.control;

import bg.tuvarna.timetable.planning.entity.RoomsChanged;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.enterprise.event.TransactionPhase;

/**
 * Has the imports kept in memory forgotten after a room was corrected, closed or reopened (#891). It
 * hears the change after its commit, so the next read finds the new catalogue.
 */
@ApplicationScoped
class ChangedRoomsObserver {

  private final DatasetService datasets;

  ChangedRoomsObserver(DatasetService datasets) {
    this.datasets = datasets;
  }

  void onRoomsChanged(@Observes(during = TransactionPhase.AFTER_SUCCESS) RoomsChanged event) {
    datasets.forgetAll();
  }
}
