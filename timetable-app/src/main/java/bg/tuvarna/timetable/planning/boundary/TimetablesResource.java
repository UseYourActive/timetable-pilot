package bg.tuvarna.timetable.planning.boundary;

import static bg.tuvarna.timetable.commons.boundary.Roles.ADMIN;
import static bg.tuvarna.timetable.commons.boundary.Roles.STAFF;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import bg.tuvarna.timetable.api.TimetablesApi;
import bg.tuvarna.timetable.api.model.ChangeKind;
import bg.tuvarna.timetable.api.model.ChangePlace;
import bg.tuvarna.timetable.api.model.ClassMatches;
import bg.tuvarna.timetable.api.model.ConstraintViolation;
import bg.tuvarna.timetable.api.model.FilterOptions;
import bg.tuvarna.timetable.api.model.GenerateRequest;
import bg.tuvarna.timetable.api.model.GroupChangeCount;
import bg.tuvarna.timetable.api.model.LessonRoom;
import bg.tuvarna.timetable.api.model.LessonType;
import bg.tuvarna.timetable.api.model.MoveRequest;
import bg.tuvarna.timetable.api.model.MoveResult;
import bg.tuvarna.timetable.api.model.PinRequest;
import bg.tuvarna.timetable.api.model.Publication;
import bg.tuvarna.timetable.api.model.RoomOption;
import bg.tuvarna.timetable.api.model.RoomType;
import bg.tuvarna.timetable.api.model.RuleChange;
import bg.tuvarna.timetable.api.model.Sheet;
import bg.tuvarna.timetable.api.model.SheetCell;
import bg.tuvarna.timetable.api.model.SheetDay;
import bg.tuvarna.timetable.api.model.SheetEntry;
import bg.tuvarna.timetable.api.model.SheetRoom;
import bg.tuvarna.timetable.api.model.SheetRow;
import bg.tuvarna.timetable.api.model.SolveStatus;
import bg.tuvarna.timetable.api.model.SubstitutionNeed;
import bg.tuvarna.timetable.api.model.TeacherChangeCount;
import bg.tuvarna.timetable.api.model.TeacherOption;
import bg.tuvarna.timetable.api.model.TimetableChange;
import bg.tuvarna.timetable.api.model.TimetableChanges;
import bg.tuvarna.timetable.api.model.TimetableStatus;
import bg.tuvarna.timetable.api.model.WeekParity;
import bg.tuvarna.timetable.commons.boundary.ProblemMappers;
import bg.tuvarna.timetable.commons.boundary.SuccessStatus;
import bg.tuvarna.timetable.export.control.ExportFileStore;
import bg.tuvarna.timetable.export.control.RoomSheets;
import bg.tuvarna.timetable.export.control.SheetBuilder;
import bg.tuvarna.timetable.export.entity.ExportFile;
import bg.tuvarna.timetable.export.entity.SheetFilter;
import bg.tuvarna.timetable.planning.control.LessonCancellationService;
import bg.tuvarna.timetable.planning.control.SheetCache;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.entity.AcademicHour;
import bg.tuvarna.timetable.planning.entity.DatedAbsence;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonChange;
import bg.tuvarna.timetable.planning.entity.Move;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RoomChoice;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Substitution;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.TimetableDiff;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.planning.entity.ViolationSummary;
import bg.tuvarna.timetable.render.control.HtmlRenderer;
import io.quarkus.security.ForbiddenException;
import io.quarkus.security.UnauthorizedException;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.annotation.security.PermitAll;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.BadRequestException;
import jakarta.ws.rs.NotFoundException;
import jakarta.ws.rs.core.Response;
import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * Starts and follows solver runs; serves the sheets, filters and HTML export of their results.
 * Staff and admin may do everything; anonymous visitors see only published timetables, and a draft
 * or a missing timetable gives them the same 401, so they cannot tell whether a draft exists
 * (Q004).
 */
public class TimetablesResource implements TimetablesApi {

  private static final java.time.format.DateTimeFormatter HH_MM =
      java.time.format.DateTimeFormatter.ofPattern("HH:mm");

  private final TimetableService timetables;
  private final LessonCancellationService cancellations;
  private final SheetCache sheets;
  private final ExportFileStore exportFiles;
  private final SecurityIdentity identity;

  public TimetablesResource(
      TimetableService timetables,
      LessonCancellationService cancellations,
      SheetCache sheets,
      ExportFileStore exportFiles,
      SecurityIdentity identity) {
    this.timetables = timetables;
    this.cancellations = cancellations;
    this.sheets = sheets;
    this.exportFiles = exportFiles;
    this.identity = identity;
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  @SuccessStatus(202)
  public TimetableStatus startTimetable(GenerateRequest request) {
    return timetables
        .start(request.getDatasetId(), request.getTimeLimitSeconds(), request.getFromTimetableId())
        .map(TimetablesResource::status)
        .orElseThrow(() ->
            new NotFoundException(
                request.getFromTimetableId() == null
                    ? "Няма импорт " + request.getDatasetId()
                    : "Няма импорт "
                        + request.getDatasetId()
                        + " или разпис "
                        + request.getFromTimetableId()));
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public TimetableStatus pinLessons(UUID timetableId, PinRequest request) {
    return timetables
        .pin(timetableId, request.getLessonIds(), request.getPinned(), request.getVersion())
        .map(TimetablesResource::status)
        .orElseThrow(() -> notFound(timetableId));
  }

  @Override
  @PermitAll
  public List<TimetableStatus> listTimetables(@Nullable Boolean includeCancelled) {
    boolean staff = isStaff();
    return timetables.list(Boolean.TRUE.equals(includeCancelled)).stream()
        .filter(run -> staff || run.isPublic())
        .map(TimetablesResource::status)
        .toList();
  }

  @Override
  @PermitAll
  public TimetableStatus getTimetable(UUID timetableId) {
    return status(visible(timetableId));
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public TimetableStatus stopTimetable(UUID timetableId) {
    return timetables
        .stop(timetableId)
        .map(TimetablesResource::status)
        .orElseThrow(() -> notFound(timetableId));
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public TimetableStatus publishTimetable(UUID timetableId) {
    var published = timetables.publish(timetableId, user());
    sheets.drop(timetableId);
    return published.map(TimetablesResource::status).orElseThrow(() -> notFound(timetableId));
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public TimetableStatus cancelTimetable(UUID timetableId) {
    var cancelled = timetables.cancel(timetableId, user());
    sheets.drop(timetableId);
    return cancelled.map(TimetablesResource::status).orElseThrow(() -> notFound(timetableId));
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public List<ConstraintViolation> getViolations(UUID timetableId) {
    return timetables.violations(timetableId).orElseThrow(() -> notFound(timetableId)).stream()
        .map(TimetablesResource::violation)
        .toList();
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public TimetableChanges getTimetableChanges(UUID timetableId, @Nullable UUID against) {
    return timetables
        .changes(timetableId, against)
        .map(diff -> changes(timetableId, diff))
        .orElseThrow(() ->
            new NotFoundException(
                against == null
                    ? "Няма разпис " + timetableId
                    : "Няма разпис " + timetableId + " или " + against));
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public ClassMatches getClassMatches(UUID timetableId, @Nullable UUID datasetId) {
    if (datasetId == null) {
      throw new BadRequestException(
          ProblemMappers.problem(
              Response.Status.BAD_REQUEST,
              "Посочете импорт (datasetId), чиито занятия да се търсят"));
    }
    return timetables
        .classMatches(timetableId, datasetId)
        .map(matches ->
            new ClassMatches()
                .timetableId(timetableId)
                .datasetId(datasetId)
                .recognised(matches.recognised())
                .added(matches.added())
                .removed(matches.removed()))
        .orElseThrow(
            () -> new NotFoundException("Няма разпис " + timetableId + " или импорт " + datasetId));
  }

  static TimetableChanges changes(UUID timetableId, TimetableDiff diff) {
    return new TimetableChanges()
        .timetableId(timetableId)
        .against(diff.against())
        .changed(diff.lines().size())
        .teachers(diff.teachers())
        .groups(diff.groups())
        .byTeacher(
            diff.byTeacher().entrySet().stream()
                .map(entry ->
                    new TeacherChangeCount()
                        .teacherId(entry.getKey().id())
                        .teacher(entry.getKey().name())
                        .count(entry.getValue()))
                .toList())
        .byGroup(
            diff.byGroup().entrySet().stream()
                .map(entry ->
                    new GroupChangeCount()
                        .key(entry.getKey())
                        .specialty(entry.getValue().group().specialty())
                        .course(entry.getValue().group().course())
                        .group(entry.getValue().group().group())
                        .label(entry.getValue().label())
                        .count(entry.getValue().count()))
                .toList())
        .lines(diff.lines().stream().map(TimetablesResource::change).toList());
  }

  private static TimetableChange change(LessonChange line) {
    return new TimetableChange()
        .lessonId(line.spec().id())
        .kind(ChangeKind.fromValue(line.kind().name()))
        .subject(line.spec().subject())
        .type(LessonType.fromValue(line.spec().type().name()))
        .typeLabel(line.spec().type().label())
        .groups(line.spec().groups().stream().map(StudentGroup::label).toList())
        .teacher(line.spec().teacher().name())
        .teacherId(line.spec().teacher().id())
        .parity(WeekParity.fromValue(line.spec().weeks().parity().name()))
        .before(place(line.before()))
        .after(place(line.after()));
  }

  private static @Nullable ChangePlace place(LessonChange.@Nullable Placement placement) {
    if (placement == null) {
      return null;
    }
    return new ChangePlace()
        .day(placement.timeslot().day().name())
        .startHour(placement.timeslot().startHour())
        .date(placement.timeslot().date())
        .room(placement.roomId());
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public MoveResult moveLesson(UUID timetableId, MoveRequest request) {
    return timetables
        .move(timetableId, move(request), Boolean.TRUE.equals(request.getPreview()))
        .map(TimetablesResource::moveResult)
        .orElseThrow(() -> notFound(timetableId));
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public List<LessonRoom> listLessonRooms(
      UUID timetableId,
      @Nullable String lessonId,
      @Nullable String day,
      @Nullable Integer startHour) {
    if (lessonId == null || day == null || startHour == null) {
      throw new IllegalArgumentException(
          "Посочете занятие (lessonId), ден (day) и начален час (startHour)");
    }
    return timetables
        .lessonRooms(timetableId, lessonId, new Timeslot(day(day), startHour))
        .orElseThrow(() -> notFound(timetableId))
        .stream()
        .map(TimetablesResource::lessonRoom)
        .toList();
  }

  private static LessonRoom lessonRoom(RoomChoice choice) {
    return new LessonRoom()
        .id(choice.room().id())
        .type(RoomType.fromValue(choice.room().type().name()))
        .capacity(choice.room().capacity())
        .free(choice.free());
  }

  static Move move(MoveRequest request) {
    String day = request.getDay();
    Integer startHour = request.getStartHour();
    if ((day == null) != (startHour == null)) {
      throw new IllegalArgumentException("Новият ден и началният час се посочват заедно");
    }
    Timeslot slot = null;
    if (day != null && startHour != null) {
      slot = new Timeslot(day(day), startHour);
    }
    return new Move(request.getLessonId(), slot, request.getRoomId(), request.getVersion());
  }

  private static DayOfWeek day(String day) {
    try {
      return DayOfWeek.valueOf(day.trim().toUpperCase(java.util.Locale.ROOT));
    } catch (IllegalArgumentException e) {
      throw new IllegalArgumentException("Няма ден " + day + " (например MONDAY)", e);
    }
  }

  static MoveResult moveResult(bg.tuvarna.timetable.planning.entity.MoveResult result) {
    HardSoftScore score = HardSoftScore.parseScore(result.score());
    return new MoveResult()
        .scoreBefore(result.scoreBefore())
        .score(result.score())
        .hardScore((int) score.hardScore())
        .softScore((int) score.softScore())
        .feasible(result.feasible())
        .saved(result.saved())
        .version(result.version())
        .changes(
            result.changes().stream()
                .map(change ->
                    new RuleChange()
                        .constraint(change.rule().description())
                        .rule(change.rule().specRule())
                        .hard(change.hard())
                        .matchesBefore(change.matchesBefore())
                        .matches(change.matches())
                        .scoreBefore(change.scoreBefore())
                        .score(change.score())
                        .worse(change.worse())
                        .examples(change.examples()))
                .toList())
        .violations(result.violations().stream().map(TimetablesResource::violation).toList());
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public List<SubstitutionNeed> listSubstitutions(UUID timetableId) {
    return cancellations
        .substitutions(timetableId)
        .orElseThrow(() -> notFound(timetableId))
        .stream()
        .map(TimetablesResource::substitution)
        .toList();
  }

  static SubstitutionNeed substitution(Substitution s) {
    DatedAbsence a = s.absence();
    SubstitutionNeed need =
        new SubstitutionNeed()
            .date(a.date())
            .dayLabel(TimeGrid.dayLabel(a.date().getDayOfWeek()))
            .week(s.week())
            .teacherId(a.teacherId())
            .teacherName(s.teacherName())
            .reason(a.reason())
            .from(a.from().format(HH_MM))
            .to(a.to().equals(LocalTime.MAX) ? "24:00" : a.to().format(HH_MM))
            .status(
                s.lesson() != null
                    ? SubstitutionNeed.StatusEnum.NEEDED
                    : s.week() == 0
                        ? SubstitutionNeed.StatusEnum.OUTSIDE_TERM
                        : SubstitutionNeed.StatusEnum.NO_CLASS)
            .groups(List.of())
            .cancelled(s.cancelled() ? true : null);
    Lesson lesson = s.lesson();
    if (lesson != null) {
      List<AcademicHour> hours = lesson.isDated() ? TimeGrid.partTimeHours() : TimeGrid.hours();
      int lastHour = Math.min(lesson.getEndHour() - 1, TimeGrid.HOURS_PER_DAY);
      need.lessonId(lesson.getId())
          .subject(lesson.getSpec().subject())
          .typeLabel(lesson.getType().label())
          .start(hours.get(lesson.getStartHour() - 1).start().format(HH_MM))
          .end(hours.get(lastHour - 1).end().format(HH_MM))
          .room(lesson.assignedRoom().id())
          .groups(lesson.getGroups().stream().map(StudentGroup::toString).toList());
    }
    return need;
  }

  @Override
  @PermitAll
  public FilterOptions getFilterOptions(
      UUID timetableId,
      @Nullable String teacher,
      @Nullable String specialty,
      @Nullable Integer course,
      @Nullable String group,
      @Nullable String q,
      @Nullable String studyForm,
      @Nullable String academicYear,
      @Nullable String department,
      @Nullable String faculty) {
    SheetCache.Sheets all = all(visible(timetableId));
    var values =
        SheetBuilder.values(
            SheetBuilder.filter(
                all.plain(),
                new SheetFilter(
                    teacher,
                    specialty,
                    course,
                    group,
                    q,
                    studyForm,
                    academicYear,
                    department,
                    faculty),
                all.teachers()),
            all.teachers());
    return new FilterOptions()
        .teachers(
            values.teachers().entrySet().stream()
                .map(e -> new TeacherOption().id(e.getKey()).name(e.getValue()))
                .sorted(Comparator.comparing(TeacherOption::getName))
                .toList())
        .specialties(values.specialties())
        .courses(values.courses())
        .groups(values.groups())
        .studyForms(values.studyForms())
        .academicYears(values.academicYears())
        .departments(values.departments())
        .faculties(values.faculties())
        .rooms(
            all.rooms().stream()
                .map(sheet -> Objects.requireNonNull(sheet.room()))
                .map(room ->
                    new RoomOption()
                        .id(room.id())
                        .type(RoomType.fromValue(room.type().name()))
                        .capacity(room.capacity()))
                .toList());
  }

  @Override
  @PermitAll
  public List<Sheet> listSheets(
      UUID timetableId,
      @Nullable String teacher,
      @Nullable String specialty,
      @Nullable Integer course,
      @Nullable String group,
      @Nullable String q,
      @Nullable String studyForm,
      @Nullable String academicYear,
      @Nullable String department,
      @Nullable String faculty) {
    TimetableRun run = visible(timetableId);
    boolean draft = run.isDraft();
    return sheets(
            run,
            new SheetFilter(
                teacher, specialty, course, group, q, studyForm, academicYear, department, faculty))
        .stream()
        .map(sheet -> draft ? draftSheet(sheet) : sheet(sheet))
        .toList();
  }

  @Override
  @PermitAll
  public List<Sheet> listRoomSheets(
      UUID timetableId, @Nullable String room, @Nullable RoomType roomType) {
    TimetableRun run = visible(timetableId);
    boolean draft = run.isDraft();
    var type =
        roomType == null
            ? null
            : bg.tuvarna.timetable.planning.entity.RoomType.valueOf(roomType.name());
    return RoomSheets.filter(all(run).rooms(), room, type).stream()
        .map(sheet -> draft ? draftSheet(sheet) : sheet(sheet))
        .toList();
  }

  @Override
  @PermitAll
  public String exportHtml(
      UUID timetableId,
      @Nullable String teacher,
      @Nullable String specialty,
      @Nullable Integer course,
      @Nullable String group,
      @Nullable String q,
      @Nullable String studyForm,
      @Nullable String academicYear,
      @Nullable String department,
      @Nullable String faculty) {
    TimetableRun run = visible(timetableId);
    SheetFilter filter =
        new SheetFilter(
            teacher, specialty, course, group, q, studyForm, academicYear, department, faculty);
    // After a move (#533) or a change of the dates (#543) the stored file is old until the export
    // service has written it again.
    if (filter.isEmpty() && timetables.exportIsCurrent(run.id())) {
      var stored = exportFiles.find(timetableId, ExportFile.HTML);
      if (stored.isPresent()) {
        return stored.get().content();
      }
    }
    return HtmlRenderer.render(
        sheets(run, filter).stream().map(TimetablesResource::sheet).toList(),
        new GridResource().getTimeGrid());
  }

  private List<bg.tuvarna.timetable.export.entity.Sheet> sheets(
      TimetableRun run, SheetFilter filter) {
    SheetCache.Sheets all = all(run);
    return SheetBuilder.filter(all.sheets(), filter, all.teachers());
  }

  /** Every sheet of a visible run, from memory once built (ticket #423). */
  private SheetCache.Sheets all(TimetableRun run) {
    return sheets.sheets(run).orElseThrow(() -> notFound(run.id()));
  }

  // ------------------------------------------------------------------ access

  private boolean isStaff() {
    return identity.hasRole(STAFF) || identity.hasRole(ADMIN);
  }

  private String user() {
    return identity.getPrincipal().getName();
  }

  /**
   * The run when the caller may see it: everybody a published one, staff and admin every one.
   *
   * @throws UnauthorizedException (401) for an anonymous visitor, {@link ForbiddenException} (403)
   *     for a login without a staff role, both for a run that is not published and for one that
   *     does not exist, so the answer never tells that a draft exists
   * @throws NotFoundException (404) for staff and a run that does not exist
   */
  private TimetableRun visible(UUID id) {
    return visible(timetables, identity, id);
  }

  /**
   * The run when this caller may see it, by the rules of {@link #visible(UUID)}; shared with the
   * other resources that serve a timetable's results.
   */
  static TimetableRun visible(TimetableService timetables, SecurityIdentity identity, UUID id) {
    var run = timetables.find(id);
    if (identity.hasRole(STAFF) || identity.hasRole(ADMIN)) {
      return run.orElseThrow(() -> notFound(id));
    }
    if (run.isEmpty() || !run.get().isPublic()) {
      String why = "Непубликуваните разписи са само за служители";
      throw identity.isAnonymous() ? new UnauthorizedException(why) : new ForbiddenException(why);
    }
    return run.get();
  }

  // ------------------------------------------------------------------ mapping

  static TimetableStatus status(TimetableRun run) {
    TimetableStatus status =
        new TimetableStatus()
            .id(run.id())
            .datasetId(run.datasetId())
            .status(SolveStatus.fromValue(run.status().name()))
            .lessons(run.lessonCount())
            .unassigned(run.unassigned())
            .createdAt(run.createdAt())
            .finishedAt(run.finishedAt())
            .timeLimitSeconds(run.timeLimitSeconds())
            .version(run.version())
            .sourceTimetableId(run.sourceTimetableId())
            .moved(run.moved())
            .replacedTimetableId(run.replacedTimetableId())
            .error(run.error());
    PublicationState publication = run.publication();
    if (publication != null) {
      status
          .publication(Publication.fromValue(publication.state().name()))
          .publishedAt(publication.publishedAt())
          .publishedBy(publication.publishedBy())
          .cancelledAt(publication.cancelledAt())
          .cancelledBy(publication.cancelledBy());
    }
    String score = run.score();
    // Without a score nothing was solved yet, so the run is not feasible either (#535).
    status.feasible(false);
    if (score != null) {
      HardSoftScore parsed = HardSoftScore.parseScore(score);
      status
          .score(score)
          .hardScore((int) parsed.hardScore())
          .softScore((int) parsed.softScore())
          .feasible(parsed.isFeasible() && run.unassigned() == 0);
    }
    return status;
  }

  static ConstraintViolation violation(ViolationSummary summary) {
    return new ConstraintViolation()
        .constraint(summary.rule().description())
        .rule(summary.rule().specRule())
        .hard(summary.hard())
        .matches(summary.matches())
        .score(summary.score())
        .examples(summary.examples())
        .causes(summary.causes().isEmpty() ? null : summary.causes());
  }

  static Sheet sheet(bg.tuvarna.timetable.export.entity.Sheet sheet) {
    return new Sheet()
            .key(sheet.key())
            .academicYear(sheet.academicYear())
            .semester(sheet.semester())
            .course(sheet.course())
            .courseRoman(sheet.courseRoman())
            .stream(sheet.stream())
            .specialty(sheet.specialty())
            .specialtyShort(sheet.specialtyShort())
            .group(sheet.group())
            .language(sheet.language())
            .subgroups(sheet.subgroups())
            .entries(sheet.entries().stream().map(TimetablesResource::entry).toList())
            .days(sheet.days().stream().map(TimetablesResource::day).toList())
            .electives(sheet.electives())
            .notes(sheet.notes())
            .room(room(sheet.room()));
  }

  private static @Nullable SheetRoom room(
      bg.tuvarna.timetable.export.entity.@Nullable SheetRoom room) {
    if (room == null) {
      return null;
    }
    return new SheetRoom()
        .id(room.id())
        .type(RoomType.fromValue(room.type().name()))
        .capacity(room.capacity())
        .occupancy(room.occupancy());
  }

  /** The sheet of a draft: its pinned classes are marked for the editor (#558). */
  private static Sheet draftSheet(bg.tuvarna.timetable.export.entity.Sheet sheet) {
    return sheet(sheet)
        .entries(
            sheet.entries().stream()
                .map(entry -> entry(entry).pinned(entry.pinned() ? true : null))
                .toList());
  }

  static SheetEntry entry(bg.tuvarna.timetable.export.entity.SheetEntry entry) {
    return new SheetEntry()
        .lessonId(entry.lessonId())
        .day(entry.day().name())
        .startHour(entry.startHour())
        .hours(entry.hours())
        .subgroup(entry.subgroup())
        .type(LessonType.fromValue(entry.type().name()))
        .typeLabel(entry.type().label())
        .subject(entry.subject())
        .subjectShort(entry.subjectShort())
        .teacher(entry.teacher())
        .teacherId(entry.teacherId())
        .room(entry.room())
        .weeks(entry.weeks())
        .parity(WeekParity.fromValue(entry.parity().name()))
        .weekNumbers(entry.weekNumbers())
        .date(entry.date())
        .groups(entry.groups())
        .cancelledDates(entry.cancelledDates())
        .earlier(place(entry.earlier()));
  }

  private static SheetDay day(bg.tuvarna.timetable.export.entity.SheetDay day) {
    return new SheetDay()
        .day(day.day().name())
        .label(day.label())
        .date(day.date())
        .holiday(day.date() == null ? null : day.holiday())
        .rows(
            day.rows().stream()
                .map(row ->
                    new SheetRow()
                        .subgroup(row.subgroup())
                        .cells(
                            row.cells().stream()
                                .map(cell ->
                                    new SheetCell()
                                        .startHour(cell.startHour())
                                        .colSpan(cell.colSpan())
                                        .rowSpan(cell.rowSpan())
                                        .entries(cell.entries())
                                        .shaded(cell.shaded()))
                                .toList()))
                .toList());
  }

  private static NotFoundException notFound(UUID id) {
    return new NotFoundException("Няма разпис " + id);
  }
}
