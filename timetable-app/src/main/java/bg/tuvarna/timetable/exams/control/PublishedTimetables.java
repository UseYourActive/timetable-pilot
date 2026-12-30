package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.exams.entity.WeeklyCheck;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.settings.control.SettingsStore;
import jakarta.enterprise.context.ApplicationScoped;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.Optional;

/** The weekly timetable that a new exam run is planned around (E17, E18). */
@ApplicationScoped
public class PublishedTimetables {

  private final TimetableService timetables;
  private final DatasetService datasets;
  private final SettingsStore settings;

  PublishedTimetables(
      TimetableService timetables, DatasetService datasets, SettingsStore settings) {
    this.timetables = timetables;
    this.datasets = datasets;
    this.settings = settings;
  }

  /**
   * A published weekly timetable with its classes.
   *
   * @param source what the run records about it
   * @param timetable its classes with their places
   * @param termStart the first teaching day, which gives its weeks their dates
   */
  public record Published(WeeklyCheck.Source source, Timetable timetable, LocalDate termStart) {}

  /**
   * The timetable published last, of whatever import. One term start is stored for the whole
   * application, so it is taken to belong to that term.
   */
  public Optional<Published> newest() {
    return timetables.newestPublished().flatMap(this::published);
  }

  private Optional<Published> published(TimetableRun run) {
    PublicationState publication = run.publication();
    OffsetDateTime at = publication == null ? null : publication.publishedAt();
    if (at == null) {
      return Optional.empty();
    }
    return datasets
        .find(run.datasetId())
        .map(dataset -> new WeeklyCheck.Source(run.id(), dataset.name(), at))
        .flatMap(source ->
            timetables
                .assignments(run.id())
                .map(timetable -> new Published(source, timetable, settings.termStart())));
  }
}
