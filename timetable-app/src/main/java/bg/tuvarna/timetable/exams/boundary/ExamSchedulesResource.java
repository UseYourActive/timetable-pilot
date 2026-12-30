package bg.tuvarna.timetable.exams.boundary;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import bg.tuvarna.timetable.api.ExamsApi;
import bg.tuvarna.timetable.api.model.CalendarLink;
import bg.tuvarna.timetable.api.model.ConstraintViolation;
import bg.tuvarna.timetable.api.model.ExamDay;
import bg.tuvarna.timetable.api.model.ExamGenerateRequest;
import bg.tuvarna.timetable.api.model.ExamInput;
import bg.tuvarna.timetable.api.model.ExamKind;
import bg.tuvarna.timetable.api.model.ExamMoveRequest;
import bg.tuvarna.timetable.api.model.ExamPlaces;
import bg.tuvarna.timetable.api.model.ExamProposal;
import bg.tuvarna.timetable.api.model.ExamScheduleStatus;
import bg.tuvarna.timetable.api.model.ExamSessionInput;
import bg.tuvarna.timetable.api.model.ExamSessionSummary;
import bg.tuvarna.timetable.api.model.ExamWeeklyCheck;
import bg.tuvarna.timetable.api.model.IgnoredWish;
import bg.tuvarna.timetable.api.model.MoveResult;
import bg.tuvarna.timetable.api.model.Publication;
import bg.tuvarna.timetable.api.model.RoomOption;
import bg.tuvarna.timetable.api.model.RoomType;
import bg.tuvarna.timetable.api.model.RuleChange;
import bg.tuvarna.timetable.api.model.ScheduledExam;
import bg.tuvarna.timetable.api.model.SolveStatus;
import bg.tuvarna.timetable.api.model.UncheckedExaminer;
import bg.tuvarna.timetable.commons.boundary.ExamMappers;
import bg.tuvarna.timetable.commons.boundary.ProblemMappers;
import bg.tuvarna.timetable.commons.boundary.Roles;
import bg.tuvarna.timetable.commons.boundary.SuccessStatus;
import bg.tuvarna.timetable.exams.control.ExamDocuments;
import bg.tuvarna.timetable.exams.control.ExamPlacements;
import bg.tuvarna.timetable.exams.control.ExamProposals;
import bg.tuvarna.timetable.exams.control.ExamScheduleService;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamMove;
import bg.tuvarna.timetable.exams.entity.ExamMoveResult;
import bg.tuvarna.timetable.exams.entity.ExamRuleChange;
import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.exams.entity.ExamSessionInfo;
import bg.tuvarna.timetable.exams.entity.ExamViolation;
import bg.tuvarna.timetable.exams.entity.IgnoredPreference;
import bg.tuvarna.timetable.exams.entity.Semester;
import bg.tuvarna.timetable.exams.entity.WeeklyCheck;
import bg.tuvarna.timetable.export.control.ExamCalendarFileStore;
import bg.tuvarna.timetable.export.entity.ExamCalendarFile;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.render.control.ExamHtmlRenderer;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.security.ForbiddenException;
import io.quarkus.security.UnauthorizedException;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.annotation.security.PermitAll;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.BadRequestException;
import jakarta.ws.rs.NotFoundException;
import jakarta.ws.rs.core.Response;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * Imports exam sessions, starts and follows exam solver runs and serves their results (F8, F13,
 * F14, F15). Staff and admin may do everything; anonymous visitors see only published schedules
 * (Q004, ADR 0010).
 *
 * <p>Exam calendars (F12, ticket #259): the list follows the schedule's visibility; the file itself
 * is public at an address that names its stable key, because calendar apps subscribe without a
 * token, and only the newest published schedule's file is ever served.
 */
public class ExamSchedulesResource implements ExamsApi {

  /** The roles of ADR 0010. */
  static final String STAFF = Roles.STAFF;

  static final String ADMIN = Roles.ADMIN;

  private final ExamScheduleService schedules;
  private final ExamProposals proposals;
  private final ExamCalendarFileStore calendarFiles;
  private final ObjectMapper mapper;
  private final SecurityIdentity identity;

  public ExamSchedulesResource(
      ExamScheduleService schedules,
      ExamProposals proposals,
      ExamCalendarFileStore calendarFiles,
      ObjectMapper mapper,
      SecurityIdentity identity) {
    this.schedules = schedules;
    this.proposals = proposals;
    this.calendarFiles = calendarFiles;
    this.mapper = mapper;
    this.identity = identity;
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public ExamProposal proposeExams(UUID datasetId, String semester) {
    Semester asked = Semester.byName(semester).orElseThrow(() -> unknownSemester(semester));
    return proposals
        .propose(datasetId, asked)
        .map(this::proposal)
        .orElseThrow(() -> new NotFoundException("Няма импортирани данни " + datasetId));
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  @SuccessStatus(201)
  public ExamSessionSummary importExamSession(
      ExamSessionInput examSessionInput, @Nullable String name) {
    bg.tuvarna.timetable.exams.control.ExamSessionInput input =
        mapper.convertValue(
            examSessionInput, bg.tuvarna.timetable.exams.control.ExamSessionInput.class);
    return summary(schedules.importSession(input, name));
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public List<ExamSessionSummary> listExamSessions() {
    return schedules.sessions().stream().map(ExamSchedulesResource::summary).toList();
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  @SuccessStatus(202)
  public ExamScheduleStatus startExamSchedule(ExamGenerateRequest request) {
    UUID session = request.getSessionId();
    UUID source = request.getFromExamScheduleId();
    return schedules
        .start(session, request.getTimeLimitSeconds(), source)
        .map(this::status)
        .orElseThrow(() ->
            source == null || !schedules.hasSession(session)
                ? new NotFoundException("Няма изпитна сесия " + session)
                : notFound(source));
  }

  @Override
  @PermitAll
  public List<ExamScheduleStatus> listExamSchedules(@Nullable Boolean includeCancelled) {
    boolean staff = isStaff();
    List<ExamRun> runs =
        schedules.list(Boolean.TRUE.equals(includeCancelled)).stream()
            .filter(run -> staff || run.isPublic())
            .toList();
    return statuses(runs);
  }

  @Override
  @PermitAll
  public ExamScheduleStatus getExamSchedule(UUID examScheduleId) {
    return status(visible(examScheduleId));
  }

  @Override
  @PermitAll
  public List<ScheduledExam> listScheduledExams(UUID examScheduleId) {
    visible(examScheduleId);
    return ExamPlacements.byTime(
            schedules.schedule(examScheduleId).orElseThrow(() -> notFound(examScheduleId)))
        .stream()
        .map(ExamSchedulesResource::exam)
        .toList();
  }

  @Override
  @PermitAll
  public List<ConstraintViolation> getExamViolations(UUID examScheduleId) {
    visible(examScheduleId);
    return schedules.violations(examScheduleId).orElseThrow(() -> notFound(examScheduleId)).stream()
        .map(ExamSchedulesResource::violation)
        .toList();
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public List<IgnoredWish> listIgnoredWishes(UUID examScheduleId) {
    return schedules
        .ignoredWishes(examScheduleId)
        .orElseThrow(() -> notFound(examScheduleId))
        .stream()
        .map(ExamSchedulesResource::ignoredWish)
        .toList();
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public ExamWeeklyCheck getExamWeeklyCheck(UUID examScheduleId) {
    return schedules
        .weeklyCheck(examScheduleId)
        .map(ExamSchedulesResource::weeklyCheck)
        .orElseThrow(() -> notFound(examScheduleId));
  }

  @Override
  @PermitAll
  public List<CalendarLink> listExamCalendars(UUID examScheduleId) {
    visible(examScheduleId);
    return calendarFiles.list(examScheduleId).stream().map(ExamSchedulesResource::link).toList();
  }

  @Override
  @PermitAll
  public String exportExamHtml(
      UUID examScheduleId, @Nullable String group, @Nullable String teacher) {
    ExamRun run = visible(examScheduleId);
    ExamSessionInfo session =
        Objects.requireNonNull(schedules.sessionsOf(List.of(run)).get(run.sessionId()));
    return schedules
        .schedule(examScheduleId)
        .map(schedule ->
            ExamHtmlRenderer.render(ExamDocuments.of(schedule, session, group, teacher)))
        .orElseThrow(() -> notFound(examScheduleId));
  }

  @Override
  @PermitAll
  public String getExamCalendar(String calendarKey) {
    return calendarFiles
        .published(calendarKey)
        .map(ExamCalendarFile::content)
        .orElseThrow(() -> new NotFoundException("Няма публикуван календар " + calendarKey));
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public ExamScheduleStatus stopExamSchedule(UUID examScheduleId) {
    return schedules
        .stop(examScheduleId)
        .map(this::status)
        .orElseThrow(() -> notFound(examScheduleId));
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public ExamScheduleStatus publishExamSchedule(UUID examScheduleId) {
    return schedules
        .publish(examScheduleId, user())
        .map(this::status)
        .orElseThrow(() -> notFound(examScheduleId));
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public ExamScheduleStatus cancelExamSchedule(UUID examScheduleId) {
    return schedules
        .cancel(examScheduleId, user())
        .map(this::status)
        .orElseThrow(() -> notFound(examScheduleId));
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public MoveResult moveExam(UUID examScheduleId, ExamMoveRequest request) {
    return schedules
        .move(examScheduleId, move(request), Boolean.TRUE.equals(request.getPreview()))
        .map(ExamSchedulesResource::moveResult)
        .orElseThrow(() -> notFound(examScheduleId));
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public ExamPlaces listExamPlaces(UUID examScheduleId, @Nullable String examId) {
    if (examId == null || examId.isBlank()) {
      throw new BadRequestException(
          ProblemMappers.problem(Response.Status.BAD_REQUEST, "Липсва examId: посочете изпит."));
    }
    return schedules
        .places(examScheduleId, examId)
        .map(ExamSchedulesResource::places)
        .orElseThrow(() -> notFound(examScheduleId));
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
  private ExamRun visible(UUID id) {
    var run = schedules.find(id);
    if (isStaff()) {
      return run.orElseThrow(() -> notFound(id));
    }
    if (run.isEmpty() || !run.get().isPublic()) {
      String why = "Непубликуваните изпитни графици са само за служители";
      throw identity.isAnonymous() ? new UnauthorizedException(why) : new ForbiddenException(why);
    }
    return run.get();
  }

  // ------------------------------------------------------------------ mapping

  static ExamSessionSummary summary(ExamSessionInfo info) {
    return new ExamSessionSummary()
        .id(info.id())
        .name(info.name())
        .importedAt(info.importedAt())
        .kind(ExamKind.fromValue(info.kind().name()))
        .studyForm(ExamSessionSummary.StudyFormEnum.fromValue(info.studyForm().name()))
        .firstDay(info.firstDay())
        .lastDay(info.lastDay())
        .exams(info.exams());
  }

  /** The runs with the settings of their sessions, each session read once (#561). */
  private List<ExamScheduleStatus> statuses(List<ExamRun> runs) {
    Map<UUID, ExamSessionInfo> sessions = schedules.sessionsOf(runs);
    return runs.stream()
        .map(run -> status(run, Objects.requireNonNull(sessions.get(run.sessionId()))))
        .toList();
  }

  private ExamScheduleStatus status(ExamRun run) {
    return statuses(List.of(run)).getFirst();
  }

  static ExamScheduleStatus status(ExamRun run, ExamSessionInfo session) {
    ExamScheduleStatus status =
        new ExamScheduleStatus()
            .id(run.id())
            .sessionId(run.sessionId())
            .sessionName(session.name())
            .kind(ExamKind.fromValue(session.kind().name()))
            .studyForm(ExamScheduleStatus.StudyFormEnum.fromValue(session.studyForm().name()))
            .firstDay(session.firstDay())
            .lastDay(session.lastDay())
            .status(SolveStatus.fromValue(run.status().name()))
            .exams(run.examCount())
            .unassigned(run.unassigned())
            .createdAt(run.createdAt())
            .finishedAt(run.finishedAt())
            .timeLimitSeconds(run.timeLimitSeconds())
            .error(run.error())
            .version(run.version())
            .sourceExamScheduleId(run.sourceId())
            .moved(run.moved());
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

  static ScheduledExam exam(Exam exam) {
    return ExamMappers.exam(exam);
  }

  static CalendarLink link(ExamCalendarFile file) {
    return ExamMappers.link(file);
  }

  static ConstraintViolation violation(ExamViolation v) {
    return new ConstraintViolation()
        .constraint(v.rule().description())
        .rule(v.rule().specRule())
        .hard(v.hard())
        .matches(v.matches())
        .score(v.score())
        .reward(v.reward())
        .examples(v.examples());
  }

  private static ExamMove move(ExamMoveRequest request) {
    String start = request.getStart();
    return new ExamMove(
        request.getExamId(),
        request.getDate(),
        start == null ? null : LocalTime.parse(start),
        request.getRoomId(),
        request.getVersion());
  }

  private static ExamPlaces places(bg.tuvarna.timetable.exams.entity.ExamPlaces places) {
    return new ExamPlaces()
        .times(
            places.days().stream()
                .map(day ->
                    new ExamDay()
                        .date(day.date())
                        .starts(day.starts().stream().map(ExamMappers::time).toList()))
                .toList())
        .rooms(places.rooms().stream().map(ExamSchedulesResource::room).toList())
        .timeRefusal(places.timeRefusal())
        .roomRefusal(places.roomRefusal())
        .movedTogether(places.movedTogether().stream().map(ExamSchedulesResource::exam).toList());
  }

  private static RoomOption room(Room room) {
    return new RoomOption()
        .id(room.id())
        .type(RoomType.fromValue(room.type().name()))
        .capacity(room.capacity());
  }

  private static MoveResult moveResult(ExamMoveResult result) {
    HardSoftScore score = HardSoftScore.parseScore(result.score());
    return new MoveResult()
        .scoreBefore(result.scoreBefore())
        .score(result.score())
        .hardScore((int) score.hardScore())
        .softScore((int) score.softScore())
        .feasible(result.feasible())
        .saved(result.saved())
        .version(result.version())
        .changes(result.changes().stream().map(ExamSchedulesResource::ruleChange).toList())
        .violations(result.violations().stream().map(ExamSchedulesResource::violation).toList());
  }

  private static RuleChange ruleChange(ExamRuleChange change) {
    return new RuleChange()
        .constraint(change.rule().description())
        .rule(change.rule().specRule())
        .hard(change.hard())
        .matchesBefore(change.matchesBefore())
        .matches(change.matches())
        .scoreBefore(change.scoreBefore())
        .score(change.score())
        .worse(change.worse())
        .reward(change.reward())
        .examples(change.examples());
  }

  /** A 400 that tells staff which semesters there are. */
  private static BadRequestException unknownSemester(String name) {
    String reason = name.isBlank() ? "Липсва semester" : "Непознат semester „" + name + "“";
    return new BadRequestException(
        ProblemMappers.problem(
            Response.Status.BAD_REQUEST, reason + ": изберете ZIMEN или LETEN."));
  }

  private ExamProposal proposal(bg.tuvarna.timetable.exams.control.ExamProposal proposal) {
    return new ExamProposal()
        .semester(ExamProposal.SemesterEnum.fromValue(proposal.semester().name()))
        .academicYear(proposal.academicYear())
        .exams(
            proposal.exams().stream()
                .map(exam -> mapper.convertValue(exam, ExamInput.class))
                .toList());
  }

  static IgnoredWish ignoredWish(IgnoredPreference wish) {
    return new IgnoredWish()
        .teacher(wish.teacher())
        .kind(IgnoredWish.KindEnum.fromValue(wish.kind().name()))
        .wish(wish.wish())
        .exam(wish.exam())
        .reason(wish.reason());
  }

  private static ExamWeeklyCheck weeklyCheck(WeeklyCheck check) {
    ExamWeeklyCheck out =
        new ExamWeeklyCheck()
            .state(ExamWeeklyCheck.StateEnum.fromValue(check.state().name()))
            .classes(check.classes())
            .uncheckedExaminers(
                check.uncheckedExaminers().stream()
                    .map(examiner ->
                        new UncheckedExaminer()
                            .name(examiner.name())
                            .reason(
                                UncheckedExaminer.ReasonEnum.fromValue(examiner.reason().name())))
                    .toList());
    WeeklyCheck.Source timetable = check.timetable();
    if (timetable != null) {
      out.timetableId(timetable.id())
          .timetableName(timetable.name())
          .publishedAt(timetable.publishedAt());
    }
    return out;
  }

  private static NotFoundException notFound(UUID id) {
    return new NotFoundException("Няма изпитен график " + id);
  }
}
