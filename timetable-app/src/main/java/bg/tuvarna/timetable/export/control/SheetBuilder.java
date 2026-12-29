package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.datasets.control.GroupLabels;
import bg.tuvarna.timetable.datasets.entity.CourseProjectItem;
import bg.tuvarna.timetable.datasets.entity.SpecialtyInfo;
import bg.tuvarna.timetable.export.entity.FilterValues;
import bg.tuvarna.timetable.export.entity.Sheet;
import bg.tuvarna.timetable.export.entity.SheetDay;
import bg.tuvarna.timetable.export.entity.SheetEntry;
import bg.tuvarna.timetable.export.entity.SheetFilter;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.WeekParity;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.jspecify.annotations.Nullable;

/**
 * Builds the official sheets from a solved timetable: one per specialty, course, language and
 * group, with a row per subgroup, then filters them. A sheet always has at least one class: a
 * cohort, a week of the part-time period or a filter that leaves none gives no sheet (ticket #497).
 */
public final class SheetBuilder {

  static final String EVEN_WEEK_NOTE = "Занятията, провеждани през четна седмица, са в сив цвят.";
  static final String PROJECTS_NOTE =
      "Курсовите проекти не се разпределят в седмичния разпис; изброени са отделно.";

  /** The order of the classes on a sheet: by date, day, first hour and subgroup. */
  static final Comparator<SheetEntry> ENTRY_ORDER =
      Comparator.comparing(
              (SheetEntry entry) -> entry.date(),
              Comparator.nullsFirst(Comparator.<LocalDate>naturalOrder()))
          .thenComparing(SheetEntry::day)
          .thenComparingInt(SheetEntry::startHour)
          .thenComparing(SheetEntry::subgroup);

  private SheetBuilder() {}

  /** Every sheet, with codes and streams guessed from the specialty names. */
  public static List<Sheet> build(Timetable timetable, List<CourseProjectItem> projects) {
    return build(timetable, projects, List.of());
  }

  /**
   * Every sheet of the timetable with at least one class, sorted by specialty, course, language and
   * group.
   */
  public static List<Sheet> build(
      Timetable timetable, List<CourseProjectItem> projects, List<SpecialtyInfo> specialties) {
    Map<String, List<StudentGroup>> cohorts = new TreeMap<>();
    for (StudentGroup group : timetable.getStudentGroups()) {
      cohorts.computeIfAbsent(group.cohortKey(), key -> new ArrayList<>()).add(group);
    }
    for (Lesson lesson : timetable.getLessons()) {
      for (StudentGroup group : lesson.getGroups()) {
        List<StudentGroup> members =
            cohorts.computeIfAbsent(group.cohortKey(), key -> new ArrayList<>());
        if (!members.contains(group)) {
          members.add(group);
        }
      }
    }
    List<Sheet> sheets = new ArrayList<>();
    cohorts.forEach(
        (key, groups) -> sheets.addAll(sheets(key, groups, timetable, projects, specialties)));
    sheets.removeIf(sheet -> sheet.entries().isEmpty());
    return sheets;
  }

  /** The sheets that match the filter, without teacher data: department and faculty match none. */
  public static List<Sheet> filter(List<Sheet> sheets, SheetFilter filter) {
    return filter(sheets, filter, Map.of());
  }

  /**
   * The sheets that match every criterion of the filter (F11). A teacher, department, faculty or
   * text filter also narrows a sheet to the classes it matches. A sheet without any class is never
   * returned, whatever the filter; a combination that matches nothing gives an empty list.
   *
   * @param teachers the teachers by id, for their department and faculty
   */
  public static List<Sheet> filter(
      List<Sheet> sheets, SheetFilter filter, Map<String, Teacher> teachers) {
    List<Sheet> result = new ArrayList<>();
    for (Sheet sheet : sheets) {
      if (!matchesHeader(sheet, filter)) {
        continue;
      }
      Predicate<SheetEntry> keep = entry -> true;
      if (!SheetFilter.blank(filter.teacherId())) {
        String teacherId = filter.teacherId();
        keep = keep.and(entry -> entry.teacherId().equals(teacherId));
      }
      String department = filter.department();
      if (department != null && !department.isBlank()) {
        keep =
            keep.and(entry ->
                teacher(teachers, entry)
                    .map(Teacher::department)
                    .filter(department::equals)
                    .isPresent());
      }
      String faculty = filter.faculty();
      if (faculty != null && !faculty.isBlank()) {
        keep =
            keep.and(entry ->
                teacher(teachers, entry).map(Teacher::faculty).filter(faculty::equals).isPresent());
      }
      String query = filter.query() == null ? "" : filter.query().trim().toLowerCase(Locale.ROOT);
      if (!query.isEmpty() && !contains(sheet.specialty(), query)) {
        keep = keep.and(entry -> matchesText(entry, query));
      }
      List<SheetEntry> entries = sheet.entries().stream().filter(keep).toList();
      if (entries.isEmpty()) {
        continue;
      }
      result.add(entries.size() == sheet.entries().size() ? sheet : withEntries(sheet, entries));
    }
    return result;
  }

  /**
   * The values each filter offers, taken from the given sheets (usually already filtered, so the
   * values narrow to the chosen ones): every value returns at least one of these sheets.
   */
  public static FilterValues values(List<Sheet> sheets, Map<String, Teacher> teachers) {
    Map<String, String> teacherNames = new TreeMap<>();
    Set<String> departments = new TreeSet<>();
    Set<String> faculties = new TreeSet<>();
    for (Sheet sheet : sheets) {
      for (SheetEntry entry : sheet.entries()) {
        Optional<Teacher> teacher = teacher(teachers, entry);
        teacherNames.put(entry.teacherId(), teacher.map(Teacher::name).orElse(entry.teacher()));
        teacher.map(Teacher::department).filter(s -> !s.isBlank()).ifPresent(departments::add);
        teacher.map(Teacher::faculty).filter(s -> !s.isBlank()).ifPresent(faculties::add);
      }
    }
    return new FilterValues(
        teacherNames,
        sorted(sheets.stream().map(Sheet::specialty)),
        sheets.stream().map(Sheet::course).distinct().sorted().toList(),
        sorted(sheets.stream().map(Sheet::group)),
        sorted(sheets.stream().map(Sheet::studyForm)),
        sorted(sheets.stream().map(Sheet::academicYear)),
        List.copyOf(departments),
        List.copyOf(faculties));
  }

  private static List<String> sorted(Stream<String> values) {
    return values.filter(s -> !s.isBlank()).distinct().sorted().toList();
  }

  private static Optional<Teacher> teacher(Map<String, Teacher> teachers, SheetEntry entry) {
    return Optional.ofNullable(teachers.get(entry.teacherId()));
  }

  private static boolean matchesHeader(Sheet sheet, SheetFilter filter) {
    return matches(filter.specialty(), sheet.specialty())
        && (filter.course() == null || filter.course() == sheet.course())
        && matches(filter.group(), sheet.group())
        && matches(filter.studyForm(), sheet.studyForm())
        && matches(filter.academicYear(), sheet.academicYear());
  }

  private static boolean matches(@Nullable String wanted, String actual) {
    return wanted == null || wanted.isBlank() || wanted.equals(actual);
  }

  private static boolean matchesText(SheetEntry entry, String query) {
    return contains(entry.subject(), query)
        || contains(entry.subjectShort(), query)
        || contains(entry.teacher(), query)
        || contains(entry.room(), query);
  }

  private static boolean contains(String text, String lowerQuery) {
    return text.toLowerCase(Locale.ROOT).contains(lowerQuery);
  }

  /**
   * The sheet as one subgroup sees it (ticket #42): only its own classes and those of the whole
   * group, in one row per day. It may be left without classes; the caller leaves it out then.
   */
  public static Sheet forSubgroup(Sheet sheet, String subgroup) {
    List<SheetEntry> entries =
        sheet.entries().stream()
            .filter(entry ->
                entry.subgroup().equals(subgroup)
                    || entry.subgroup().equals(SheetEntry.ALL_SUBGROUPS))
            .toList();
    return withEntries(sheet, List.of(subgroup), entries);
  }

  private static Sheet withEntries(Sheet sheet, List<SheetEntry> entries) {
    return withEntries(sheet, sheet.subgroups(), entries);
  }

  private static Sheet withEntries(Sheet sheet, List<String> subgroups, List<SheetEntry> entries) {
    return new Sheet(
        sheet.key(),
        sheet.academicYear(),
        sheet.semester(),
        sheet.course(),
        sheet.courseRoman(),
        sheet.stream(),
        sheet.specialty(),
        sheet.specialtyShort(),
        sheet.group(),
        sheet.language(),
        subgroups,
        entries,
        relayout(sheet, subgroups, entries),
        sheet.electives(),
        sheet.notes());
  }

  private static List<SheetDay> relayout(
      Sheet sheet, List<String> subgroups, List<SheetEntry> entries) {
    if (sheet.days().stream().noneMatch(day -> day.date() != null)) {
      return SheetLayout.layout(entries, subgroups);
    }
    List<LocalDate> dates = new ArrayList<>();
    Set<LocalDate> holidays = new HashSet<>();
    for (SheetDay day : sheet.days()) {
      LocalDate date = Objects.requireNonNull(day.date());
      dates.add(date);
      if (day.holiday()) {
        holidays.add(date);
      }
    }
    return SheetLayout.layoutDates(entries, subgroups, dates, holidays);
  }

  /**
   * The sheets of one cohort: one weekly sheet, or for part-time groups (R9) one sheet per week of
   * the period that has classes, with a row per date, as on the official part-time sheets. A week
   * keeps its number in the key ({@code <cohortKey>/3}) when an earlier one is left out.
   */
  private static List<Sheet> sheets(
      String key,
      List<StudentGroup> groups,
      Timetable timetable,
      List<CourseProjectItem> projects,
      List<SpecialtyInfo> specialties) {
    Sheet sheet = sheet(key, groups, timetable, projects, specialties);
    boolean partTime =
        sheet.entries().stream().anyMatch(entry -> entry.date() != null)
            || timetable.getLessons().stream()
                .filter(lesson ->
                    lesson.getGroups().stream().anyMatch(group -> group.cohortKey().equals(key)))
                .anyMatch(
                    lesson -> lesson.getCandidateTimeslots().stream().anyMatch(Timeslot::isDated));
    Optional<PartTimePeriod> period = period(timetable, sheet.entries());
    if (!partTime || period.isEmpty()) {
      return List.of(sheet);
    }
    List<Sheet> weeks = new ArrayList<>();
    List<List<LocalDate>> dates = period.get().weeks();
    for (int i = 0; i < dates.size(); i++) {
      Set<LocalDate> week = Set.copyOf(dates.get(i));
      List<SheetEntry> entries =
          sheet.entries().stream().filter(entry -> week.contains(entry.date())).toList();
      if (entries.isEmpty()) {
        continue;
      }
      weeks.add(
          new Sheet(
              key + "/" + (i + 1),
              sheet.academicYear(),
              sheet.semester(),
              sheet.course(),
              sheet.courseRoman(),
              sheet.stream(),
              sheet.specialty(),
              sheet.specialtyShort(),
              sheet.group(),
              sheet.language(),
              sheet.subgroups(),
              entries,
              SheetLayout.layoutDates(
                  entries, sheet.subgroups(), dates.get(i), period.get().holidays()),
              sheet.electives(),
              sheet.notes()));
    }
    return weeks;
  }

  /** The chosen part-time period, or the dates the classes were placed on. */
  private static Optional<PartTimePeriod> period(Timetable timetable, List<SheetEntry> entries) {
    if (!timetable.getPartTimePeriods().isEmpty()) {
      return Optional.of(timetable.getPartTimePeriods().getFirst());
    }
    List<LocalDate> dates =
        entries.stream().map(SheetEntry::date).filter(Objects::nonNull).sorted().toList();
    return dates.isEmpty()
        ? Optional.empty()
        : Optional.of(new PartTimePeriod(dates.getFirst(), dates.getLast(), Set.of()));
  }

  private static Sheet sheet(
      String key,
      List<StudentGroup> groups,
      Timetable timetable,
      List<CourseProjectItem> projects,
      List<SpecialtyInfo> specialties) {
    StudentGroup first = groups.getFirst();
    Optional<SpecialtyInfo> info =
        specialties.stream().filter(s -> s.name().equals(first.specialty())).findFirst();
    List<String> subgroups =
        groups.stream().map(StudentGroup::subgroup).distinct().sorted().toList();
    List<SheetEntry> entries = new ArrayList<>();
    String academicYear = "";
    String semester = "";
    Map<String, String> abbreviations = new TreeMap<>();
    for (Lesson lesson : timetable.getLessons()) {
      if (!lesson.isAssigned()) {
        continue;
      }
      LessonSpec spec = lesson.getSpec();
      // A joined class that starts after the term of these groups is not theirs (R2, R3).
      List<StudentGroup> members =
          lesson.getGroups().stream()
              .filter(group -> group.cohortKey().equals(key))
              .filter(group -> !spec.weeksOf(group).isEmpty())
              .toList();
      if (members.isEmpty()) {
        continue;
      }
      List<String> attending = members.stream().map(StudentGroup::subgroup).sorted().toList();
      // One specialty and course, so one term for all of them.
      WeekSet weeks = spec.weeksOf(members.getFirst());
      academicYear = spec.academicYear();
      semester = spec.semester();
      String shortName = Names.abbreviation(spec.subject());
      if (!shortName.equals(spec.subject())) {
        abbreviations.put(shortName, spec.subject());
      }
      if (attending.equals(subgroups)) {
        entries.add(entry(lesson, weeks, SheetEntry.ALL_SUBGROUPS, shortName));
      } else {
        attending.forEach(sub -> entries.add(entry(lesson, weeks, sub, shortName)));
      }
    }
    entries.sort(ENTRY_ORDER);
    List<String> electives = electives(first, projects);
    return new Sheet(
        key,
        academicYear,
        semester,
        first.course(),
        Names.roman(first.course()),
        info.map(s -> s.streamFor(first.language())).orElse(""),
        first.specialty(),
        info.map(SpecialtyInfo::code).orElse(Names.abbreviation(first.specialty())),
        first.group(),
        first.language(),
        subgroups,
        entries,
        SheetLayout.layout(entries, subgroups),
        electives,
        notes(entries, abbreviations, !electives.isEmpty()));
  }

  static SheetEntry entry(Lesson lesson, WeekSet weeks, String subgroup, String shortName) {
    LessonSpec spec = lesson.getSpec();
    return new SheetEntry(
        lesson.getId(),
        lesson.getDay(),
        lesson.getStartHour(),
        spec.hours(),
        subgroup,
        spec.type(),
        spec.subject(),
        shortName,
        Names.shortTeacher(spec.teacher().name()),
        spec.teacher().id(),
        lesson.assignedRoom().id(),
        weeks.label(),
        weeks.parity(),
        lesson.slot().date(),
        weeks.weeks(),
        lesson.isPinned());
  }

  /** Course projects of the group: "к.пр. Web програмиране - 408ТВ". */
  private static List<String> electives(StudentGroup cohort, List<CourseProjectItem> projects) {
    Set<String> lines = new LinkedHashSet<>();
    for (CourseProjectItem project : projects) {
      boolean sameGroup =
          GroupLabels.parse(project.group())
              .map(label -> label.group().equals(cohort.group()))
              .orElse(false);
      if (sameGroup
          && project.specialty().equals(cohort.specialty())
          && project.course() == cohort.course()
          && project.language().equals(cohort.language())) {
        String room =
            project.room().isBlank() ? "" : " - " + project.room().replace('\n', ' ').trim();
        lines.add(
            "к.пр. "
                + project.discipline()
                + room
                + " ("
                + Names.shortTeacher(project.teacherName())
                + ")");
      }
    }
    return new ArrayList<>(new TreeSet<>(lines));
  }

  static List<String> notes(
      List<SheetEntry> entries, Map<String, String> abbreviations, boolean hasProjects) {
    List<String> notes = new ArrayList<>();
    if (entries.stream().anyMatch(entry -> entry.parity() == WeekParity.EVEN)) {
      notes.add(EVEN_WEEK_NOTE);
    }
    Map<String, String> used = new LinkedHashMap<>();
    Set<String> shortNames =
        entries.stream().map(SheetEntry::subjectShort).collect(Collectors.toSet());
    abbreviations.forEach((shortName, full) -> {
      if (shortNames.contains(shortName)) {
        used.put(shortName, full);
      }
    });
    if (!used.isEmpty()) {
      notes.add(
          used.entrySet().stream()
              .map(e -> e.getKey() + " – " + e.getValue())
              .collect(Collectors.joining("; ")));
    }
    if (hasProjects) {
      notes.add(PROJECTS_NOTE);
    }
    return notes;
  }
}
