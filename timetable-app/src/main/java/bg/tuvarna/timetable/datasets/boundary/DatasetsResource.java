package bg.tuvarna.timetable.datasets.boundary;

import static bg.tuvarna.timetable.commons.boundary.Roles.ADMIN;
import static bg.tuvarna.timetable.commons.boundary.Roles.STAFF;

import bg.tuvarna.timetable.api.DatasetsApi;
import bg.tuvarna.timetable.api.model.CourseProject;
import bg.tuvarna.timetable.api.model.DatasetSummary;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.commons.boundary.SuccessStatus;
import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.datasets.entity.CourseProjectItem;
import bg.tuvarna.timetable.datasets.entity.DatasetInfo;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.NotFoundException;
import java.util.List;
import java.util.UUID;

/** Imports perfokarta exports and lists them; input data are for staff only (Q004). */
@RolesAllowed({STAFF, ADMIN})
public class DatasetsResource implements DatasetsApi {

  private final DatasetService datasets;

  public DatasetsResource(DatasetService datasets) {
    this.datasets = datasets;
  }

  @Override
  @SuccessStatus(201)
  public DatasetSummary importDataset(PerfokartaExport perfokartaExport, String name) {
    return summary(datasets.importExport(perfokartaExport, name));
  }

  @Override
  public List<DatasetSummary> listDatasets() {
    return datasets.list().stream().map(DatasetsResource::summary).toList();
  }

  @Override
  public DatasetSummary getDataset(UUID datasetId) {
    return datasets
        .find(datasetId)
        .map(DatasetsResource::summary)
        .orElseThrow(() -> notFound(datasetId));
  }

  @Override
  public List<CourseProject> listCourseProjects(UUID datasetId) {
    return datasets.load(datasetId).orElseThrow(() -> notFound(datasetId)).courseProjects().stream()
        .map(DatasetsResource::project)
        .toList();
  }

  static DatasetSummary summary(DatasetInfo info) {
    return new DatasetSummary()
        .id(info.id())
        .name(info.name())
        .importedAt(info.importedAt())
        .teachers(info.counts().teachers())
        .perfokartas(info.counts().perfokartas())
        .rows(info.counts().rows())
        .fullTimeRows(info.counts().fullTimeRows())
        .partTimeRows(info.counts().partTimeRows())
        .lessons(info.counts().lessons())
        .courseProjects(info.counts().courseProjects())
        .memberships(info.counts().memberships())
        .warnings(info.warnings());
  }

  static CourseProject project(CourseProjectItem item) {
    return new CourseProject()
        .teacherName(item.teacherName())
        .discipline(item.discipline())
        .specialty(item.specialty())
        .course(item.course())
        .group(item.group())
        .language(item.language())
        .room(item.room())
        .weeks(item.weeks());
  }

  private static NotFoundException notFound(UUID id) {
    return new NotFoundException("Няма импорт " + id);
  }
}
