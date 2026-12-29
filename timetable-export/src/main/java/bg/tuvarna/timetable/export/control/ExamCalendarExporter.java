package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.api.model.ExamKind;
import bg.tuvarna.timetable.api.model.ExamScheduleStatus;
import bg.tuvarna.timetable.api.model.ExamSessionSummary;
import bg.tuvarna.timetable.api.model.ScheduledExam;
import bg.tuvarna.timetable.export.entity.ExamCalendarFile;
import bg.tuvarna.timetable.outbox.entity.ExamPlanningFinished;
import io.quarkus.narayana.jta.QuarkusTransaction;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.eclipse.microprofile.rest.client.inject.RestClient;
import org.jboss.logging.Logger;

/**
 * Observes {@link ExamPlanningFinished} and stores one iCalendar file per student group and per
 * examiner of the placed exams (ticket #258, ADR 0009). The key of a calendar is a hash of the
 * session's kind, its study form and the group or examiner, so every run of the same kind of
 * session has the same keys. Runs in its own transaction; a failure is logged and reported to the
 * event, which is tried again later (ticket #541), as {@link CalendarExporter} does.
 */
@ApplicationScoped
public class ExamCalendarExporter {

  private static final String FORMAT = "exam-ical";
  private static final Logger LOG = Logger.getLogger(ExamCalendarExporter.class);

  private final ServerClient server;
  private final ExamCalendarFileWriter writer;
  private final ExportMetrics metrics;

  public ExamCalendarExporter(
      @RestClient ServerClient server, ExamCalendarFileWriter writer, ExportMetrics metrics) {
    this.server = server;
    this.writer = writer;
    this.metrics = metrics;
  }

  /** Builds and stores the calendars of the solved exam run. */
  public void onExamPlanningFinished(@Observes ExamPlanningFinished event) {
    try {
      metrics.record(
          FORMAT,
          () ->
              QuarkusTransaction.requiringNew()
                  .run(
                      () -> writer.replace(event.examScheduleId(), files(event.examScheduleId()))));
    } catch (RuntimeException e) {
      LOG.errorf(e, "Exam calendar export failed for exam schedule %s", event.examScheduleId());
      event.failures().add(FORMAT);
    }
  }

  /** The files of one exam run: groups first, then examiners. */
  List<ExamCalendarFile> files(UUID examScheduleId) {
    ExamScheduleStatus schedule = server.examSchedule(examScheduleId);
    UUID sessionId = schedule.getSessionId();
    ExamSessionSummary session =
        server.examSessions().stream()
            .filter(s -> sessionId.equals(s.getId()))
            .findFirst()
            .orElseThrow(
                () -> new IllegalStateException("The server lists no exam session " + sessionId));
    List<ScheduledExam> exams = server.scheduledExams(examScheduleId);
    Instant stamp = Instant.now();

    Map<String, Calendar> groups = new LinkedHashMap<>();
    Map<String, Calendar> examiners = new LinkedHashMap<>();
    for (ScheduledExam exam : exams) {
      if (!ExamCalendarBuilder.isPlaced(exam)) {
        continue;
      }
      for (String group : exam.getGroups()) {
        groups.computeIfAbsent(group, k -> new Calendar()).add(exam);
      }
      for (String examiner : exam.getExaminers()) {
        examiners.computeIfAbsent(examiner, k -> new Calendar()).add(exam);
      }
    }
    List<ExamCalendarFile> files = new ArrayList<>();
    addFiles(files, groups, "exam-group-", examScheduleId, session, stamp);
    addFiles(files, examiners, "exam-teacher-", examScheduleId, session, stamp);
    return files;
  }

  private static void addFiles(
      List<ExamCalendarFile> files,
      Map<String, Calendar> calendars,
      String prefix,
      UUID examScheduleId,
      ExamSessionSummary session,
      Instant stamp) {
    calendars.forEach((owner, cal) -> {
      String name = name(owner, session.getKind());
      files.add(
          new ExamCalendarFile(
              examScheduleId,
              key(prefix, session, owner),
              name,
              ExamCalendarBuilder.build(name, session.getId(), cal.exams(), stamp)));
    });
  }

  /** The key of the calendar of a group or an examiner in a session of this kind and study form. */
  static String key(String prefix, ExamSessionSummary session, String owner) {
    return key(prefix, session.getKind(), session.getStudyForm().value(), owner);
  }

  /**
   * {@code prefix} and the first 16 hex digits of the SHA-256 of {@code <kind>|<study
   * form>|<owner>}.
   */
  public static String key(String prefix, ExamKind kind, String studyForm, String owner) {
    String text = kind + "|" + studyForm + "|" + owner;
    try {
      byte[] hash =
          MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
      return prefix + HexFormat.of().formatHex(hash).substring(0, 16);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  /** {@code <owner>, изпити}, with {@code (поправителна сесия)} for a resit session. */
  static String name(String owner, ExamKind sessionKind) {
    return owner + ", изпити" + (sessionKind == ExamKind.RESIT ? " (поправителна сесия)" : "");
  }

  /** The exams of one calendar, each once even when it lists the owner twice. */
  private static final class Calendar {
    final Map<String, ScheduledExam> byId = new LinkedHashMap<>();

    void add(ScheduledExam exam) {
      byId.putIfAbsent(exam.getId(), exam);
    }

    List<ScheduledExam> exams() {
      return new ArrayList<>(byId.values());
    }
  }
}
