package bg.tuvarna.timetable.datasets.control;

import bg.tuvarna.timetable.api.model.Perfokarta;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.api.model.PkCodeText;
import bg.tuvarna.timetable.api.model.PkIdName;
import bg.tuvarna.timetable.api.model.PkMembership;
import bg.tuvarna.timetable.api.model.PkRow;
import bg.tuvarna.timetable.api.model.PkTeacher;
import bg.tuvarna.timetable.api.model.PkYear;
import bg.tuvarna.timetable.api.model.SportClassInput;
import bg.tuvarna.timetable.datasets.entity.CourseProjectItem;
import bg.tuvarna.timetable.datasets.entity.ImportCounts;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.datasets.entity.ImportSettings;
import bg.tuvarna.timetable.datasets.entity.RoomRequest;
import bg.tuvarna.timetable.datasets.entity.WeeklyCommitment;
import bg.tuvarna.timetable.planning.entity.BlockedTime;
import bg.tuvarna.timetable.planning.entity.DatedAbsence;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import org.jspecify.annotations.Nullable;

/**
 * Turns a perfokarta export into the weekly classes to place.
 *
 * <ul>
 *   <li>Rows of one union stream ({@code unionNumber > 0}, per perfokarta and activity) are one
 *       class for every subgroup they list.
 *   <li>Other lecture rows of one perfokarta with the same discipline, specialty, course and weeks
 *       are one lecture for the whole stream; a subgroup listed twice means a second weekly
 *       lecture.
 *   <li>Other lab and seminar rows are one class each.
 *   <li>Course projects are listed separately.
 *   <li>Part-time rows are grouped the same way into part-time classes (R9): one 3-hour session per
 *       week of the row's range (open question R9a), for part-time groups of their own.
 *   <li>A perfokarta whose id was already read is skipped with a warning; the first one counts.
 *       Entries with the same teacher id are one teacher.
 * </ul>
 */
public final class LessonAssembler {

  /** Study form code of full-time study. */
  static final int FULL_TIME = 1;

  /** Study form code of part-time study. */
  static final int PART_TIME = 3;

  /** Length in academic hours of one part-time session (R9: blocks 8:15–11:00, 14:15–17:00). */
  static final int PART_TIME_HOURS = 3;

  /** Added to the specialty of part-time groups, so their sheets stay apart from full-time ones. */
  public static final String PART_TIME_SUFFIX = " (задочно)";

  private final ImportSettings settings;
  private final RoomNames roomNames;

  public LessonAssembler(ImportSettings settings, List<Room> rooms) {
    this.settings = settings;
    this.roomNames = new RoomNames(rooms);
  }

  /**
   * Class length in academic hours: 2 for every course (R2), 3 for courses 3 and 4 of the
   * configured long-class specialties (R3: Корабоводене). The official timetables confirm both.
   */
  public static int classLength(int course, boolean longClass) {
    return longClass && course >= 3 ? 3 : 2;
  }

  public ImportResult assemble(PerfokartaExport export) {
    Run run = new Run();
    for (List<PkTeacher> entries : byTeacher(nonNull(export.getTeachers()))) {
      run.teacher(entries);
    }
    int index = 0;
    for (SportClassInput sport : nonNull(export.getSportClasses())) {
      run.sport(sport, index++);
    }
    return run.result();
  }

  /**
   * The entries of each teacher, in the order of the export. A teacher who works for two
   * departments is there twice when their files are put together.
   */
  private static Collection<List<PkTeacher>> byTeacher(List<PkTeacher> entries) {
    Map<Object, List<PkTeacher>> byId = new LinkedHashMap<>();
    for (PkTeacher entry : entries) {
      String id = text(entry.getTeacherId());
      // An entry without an id is a teacher of its own.
      Object key = id.isBlank() ? new Object() : id;
      byId.computeIfAbsent(key, k -> new ArrayList<>()).add(entry);
    }
    return byId.values();
  }

  // ------------------------------------------------------------------ one import

  /** A perfokarta with the year it belongs to. */
  private record Card(PkYear year, Perfokarta perfokarta) {}

  /** What makes a weekly commitment one entry: the reason of the block is its kind. */
  private record CommitmentKey(String teacher, BlockedTime block) {}

  /** Mutable state of one assembly. */
  private final class Run {
    private final List<LessonSpec> lessons = new ArrayList<>();
    private final List<LessonSpec> partTimeLessons = new ArrayList<>();
    private final List<Teacher> teachers = new ArrayList<>();
    private final List<CourseProjectItem> projects = new ArrayList<>();
    private final List<DatedAbsence> absences = new ArrayList<>();
    private final Set<String> warnings = new LinkedHashSet<>();

    /** The notes of each weekly commitment: teacher name and block. */
    private final Map<CommitmentKey, Set<String>> commitments = new LinkedHashMap<>();

    /** The perfokartas read so far: id and the teacher whose classes they became. */
    private final Map<String, String> teacherByCard = new HashMap<>();

    private int perfokartas;
    private int rows;
    private int fullTimeRows;
    private int partTimeRows;
    private int memberships;
    private int finalYearClipped;
    private String academicYear = "";
    private String semester = "";

    /** Reads one teacher from every entry of the export with this teacher id. */
    void teacher(List<PkTeacher> entries) {
      PkTeacher pkTeacher = entries.getFirst();
      String name = text(pkTeacher.getTeacherName());
      List<Card> cards = newCards(entries, name);
      List<BlockedTime> blocked = new ArrayList<>();
      for (Card card : cards) {
        for (PkMembership membership : nonNull(card.perfokarta().getAdditionalMemberships())) {
          memberships++;
          Optional<BlockedTime> block = Memberships.weeklyBlock(membership);
          List<DatedAbsence> dated =
              Memberships.datedAbsences(text(pkTeacher.getTeacherId()), membership);
          if (block.isPresent()) {
            if (!blocked.contains(block.get())) {
              blocked.add(block.get());
            }
            commitment(name, block.get(), membership);
          } else if (!dated.isEmpty()) {
            dated.stream().filter(a -> !absences.contains(a)).forEach(absences::add);
          } else {
            warnings.add(
                "Заетост без седмичен ден/час не блокира седмицата: "
                    + name
                    + " – "
                    + text(membership.getSyvet())
                    + " "
                    + text(membership.getDayOfTheWeek())
                    + " "
                    + text(membership.getDuration()));
          }
        }
      }
      Teacher teacher =
          new Teacher(
              text(pkTeacher.getTeacherId()),
              name,
              text(pkTeacher.getDepartmentName()),
              text(pkTeacher.getFacultyName()),
              blocked);
      teachers.add(teacher);
      for (Card card : cards) {
        perfokarta(teacher, card.year(), card.perfokarta());
      }
    }

    /** Keeps the note of a commitment; the same kind, day and hours are one entry. */
    private void commitment(String teacherName, BlockedTime block, PkMembership membership) {
      BlockedTime entry =
          new BlockedTime(block.day(), block.from(), block.to(), block.reason().strip());
      Set<String> notes =
          commitments.computeIfAbsent(
              new CommitmentKey(teacherName.strip(), entry), key -> new LinkedHashSet<>());
      Memberships.note(membership).ifPresent(notes::add);
    }

    /**
     * The perfokartas of these entries whose id was not read before. The class ids are made from
     * the perfokarta id and the solver needs them unique, so a repeated one is only reported.
     */
    private List<Card> newCards(List<PkTeacher> entries, String teacherName) {
      List<Card> cards = new ArrayList<>();
      for (PkTeacher entry : entries) {
        for (PkYear year : nonNull(entry.getYears())) {
          for (Perfokarta perfokarta : nonNull(year.getPerfokartas())) {
            String id = text(perfokarta.getId());
            String readFor = id.isBlank() ? null : teacherByCard.putIfAbsent(id, teacherName);
            if (readFor == null) {
              cards.add(new Card(year, perfokarta));
            } else {
              warnings.add(
                  "Повторена перфокарта "
                      + id
                      + " на "
                      + readFor
                      + ": във файла е повече от веднъж, взета е само първата.");
            }
          }
        }
      }
      return cards;
    }

    private void perfokarta(Teacher teacher, PkYear year, Perfokarta perfokarta) {
      perfokartas++;
      String yearLabel = academicYear(year.getYear());
      String semesterLabel = semester(perfokarta.getSemesterType());
      String language = perfokarta.getLanguage() == null ? "BULGARIAN" : perfokarta.getLanguage();
      Map<String, List<Draft>> drafts = new LinkedHashMap<>();
      Map<String, List<Draft>> partTimeDrafts = new LinkedHashMap<>();
      List<PkRow> pkRows = nonNull(perfokarta.getRows());
      for (int i = 0; i < pkRows.size(); i++) {
        PkRow row = pkRows.get(i);
        rows++;
        int studyForm = code(row.getStudyForm(), code(perfokarta.getStudyForm(), FULL_TIME));
        boolean partTime = studyForm != FULL_TIME;
        if (partTime) {
          partTimeRows++;
        } else {
          fullTimeRows++;
        }
        String activity = row.getActivity() == null ? "" : text(row.getActivity().getName());
        if ("PROEKT".equals(activity)) {
          projects.add(project(teacher, language, row));
          continue;
        }
        Optional<LessonType> type = lessonType(activity);
        if (type.isEmpty()) {
          warnings.add("Непознат вид занятие '" + activity + "': " + teacher.name());
          continue;
        }
        if (partTime) {
          addToDraft(partTimeDrafts, perfokarta.getId() + "/z", i, row, type.get(), true);
          continue;
        }
        academicYear = yearLabel;
        semester = semesterLabel;
        addToDraft(drafts, perfokarta.getId(), i, row, type.get(), false);
      }
      for (List<Draft> list : drafts.values()) {
        for (Draft draft : list) {
          lessons.add(draft.toSpec(teacher, language, yearLabel, semesterLabel));
        }
      }
      for (List<Draft> list : partTimeDrafts.values()) {
        for (Draft draft : list) {
          partTimeLessons.addAll(
              draft.toPartTimeSpecs(teacher, language, yearLabel, semesterLabel));
        }
      }
    }

    /**
     * Adds a row to its class. A part-time lecture is one stream for every specialty of the
     * perfokarta with the same discipline, course and weeks: the teacher gives it once to all of
     * them (open question R9e).
     */
    private void addToDraft(
        Map<String, List<Draft>> drafts,
        String pkId,
        int rowIndex,
        PkRow row,
        LessonType type,
        boolean partTime) {
      int union = row.getUnionNumber() == null ? 0 : row.getUnionNumber();
      String key;
      if (union > 0) {
        key = "u" + union + "|" + type;
      } else if (type == LessonType.LECTURE) {
        key =
            "l|"
                + name(row.getDiscipline())
                + "|"
                + (partTime ? "" : name(row.getSpecialnost()))
                + "|"
                + course(row)
                + "|"
                + text(row.getWeeks());
      } else {
        key = "r" + rowIndex;
      }
      List<Draft> list = drafts.computeIfAbsent(key, k -> new ArrayList<>());
      String group = text(row.getGroup()).trim();
      String label = partTime ? name(row.getSpecialnost()) + "|" + group : group;
      Draft target =
          list.stream()
              .filter(draft -> union > 0 || !draft.labels.contains(label))
              .findFirst()
              .orElse(null);
      if (target == null) {
        target = new Draft(pkId + "/r" + rowIndex, type);
        list.add(target);
      }
      target.add(row, label);
    }

    void sport(SportClassInput input, int index) {
      String language = input.getLanguage() == null ? "BULGARIAN" : input.getLanguage();
      int course = input.getCourse() == null ? 1 : input.getCourse();
      String specialty = text(input.getSpecialty());
      List<StudentGroup> groups = new ArrayList<>();
      GroupLabels.parse(input.getGroup())
          .ifPresentOrElse(
              label ->
                  label
                      .subgroups()
                      .forEach(sub ->
                          groups.add(
                              new StudentGroup(specialty, course, language, label.group(), sub))),
              () -> warnings.add("Неразпозната група за спорт: " + input.getGroup()));
      if (groups.isEmpty()) {
        return;
      }
      boolean maritime = settings.isMaritime(specialty);
      int lastWeek = settings.lastWeek(course, maritime);
      WeekSet weeks =
          termWeeks(
              WeekRanges.parse(input.getWeeks()).orElse(WeekSet.fullTerm()),
              lastWeek,
              maritime,
              "спорт");
      String teacherName = input.getTeacherName() == null ? "Спорт" : input.getTeacherName();
      Teacher teacher = new Teacher("sport/" + index, teacherName, "", List.of());
      lessons.add(
          new LessonSpec(
              "sport/" + index,
              "Спорт",
              teacher,
              LessonType.SPORT,
              groups,
              classLength(course, settings.isLongClass(specialty)),
              weeks,
              lastWeek,
              Map.of(),
              groups.size() * settings.subgroupSize(),
              RoomType.SPORTS_HALL,
              Set.of(),
              false,
              false,
              "",
              semester,
              academicYear));
    }

    private CourseProjectItem project(Teacher teacher, String language, PkRow row) {
      return new CourseProjectItem(
          teacher.name(),
          name(row.getDiscipline()),
          name(row.getSpecialnost()),
          course(row),
          text(row.getGroup()),
          language,
          text(row.getRoom()),
          text(row.getWeeks()));
    }

    /**
     * Classes end by their term's last week: maritime specialties (R3) and the final year run
     * shorter terms. Clips the weeks; maritime clips are reported one by one, final-year clips are
     * counted.
     */
    private WeekSet termWeeks(WeekSet weeks, int lastWeek, boolean maritime, String what) {
      if (weeks.lastWeek() <= lastWeek) {
        return weeks;
      }
      WeekSet clipped = weeks.intersect(WeekSet.range(1, lastWeek));
      if (clipped.isEmpty()) {
        clipped = WeekSet.range(1, lastWeek);
      }
      if (maritime) {
        warnings.add(
            "Морска специалност – седмици "
                + weeks.ranges()
                + " са съкратени до "
                + clipped.ranges()
                + ": "
                + what);
      } else {
        finalYearClipped++;
      }
      return clipped;
    }

    /**
     * The groups of a joined class whose term ends before the class's last term week, with their
     * own last week. The class goes on for the others; the groups that miss weeks are named.
     */
    private Map<StudentGroup, Integer> shorterTerms(
        Map<StudentGroup, Integer> terms, int lastWeek, WeekSet weeks, String what) {
      Map<StudentGroup, Integer> shorter = new TreeMap<>(terms);
      shorter.values().removeIf(term -> term >= lastWeek);
      Map<Integer, List<String>> cut = new TreeMap<>();
      shorter.forEach((group, term) -> {
        if (weeks.lastWeek() > term) {
          cut.computeIfAbsent(term, t -> new ArrayList<>()).add(group.toString());
        }
      });
      cut.forEach((term, names) -> {
        WeekSet left = weeks.intersect(WeekSet.range(1, term));
        warnings.add(
            "Общо занятие – седмици "
                + weeks.ranges()
                + (left.isEmpty() ? " отпадат" : " са съкратени до " + left.ranges())
                + " само за "
                + String.join("; ", names)
                + ": "
                + what);
      });
      return shorter;
    }

    /** Every-other-week disciplines: subgroup б in even weeks, everything else in odd weeks. */
    private WeekSet parity(WeekSet weeks, Set<StudentGroup> groups, String what) {
      boolean onlyB = !groups.isEmpty() && groups.stream().allMatch(g -> "б".equals(g.subgroup()));
      WeekSet half = onlyB ? weeks.evenWeeks() : weeks.oddWeeks();
      if (half.isEmpty()) {
        warnings.add(
            "Дисциплина през седмица без подходящи седмици (" + weeks.ranges() + "): " + what);
        return weeks;
      }
      return half;
    }

    ImportResult result() {
      if (finalYearClipped > 0) {
        warnings.add(
            "Последен курс ("
                + settings.finalYearCourse()
                + ") – седмиците на "
                + finalYearClipped
                + " занятия са съкратени до 1-"
                + settings.finalYearLastWeek());
      }
      noteOnCommitments();
      ImportCounts counts =
          new ImportCounts(
              teachers.size(),
              perfokartas,
              rows,
              fullTimeRows,
              partTimeRows,
              lessons.size(),
              projects.size(),
              memberships);
      return new ImportResult(
          lessons,
          teachers,
          projects,
          counts,
          List.copyOf(warnings),
          settings.specialties(),
          absences,
          partTimeLessons,
          commitments.entrySet().stream().map(e -> weekly(e.getKey(), e.getValue())).toList());
    }

    /**
     * How many teachers wrote a note to a commitment that staff may lift: such a note can ask for
     * the hours that the commitment blocks. The text of a note and the names stay out of it.
     */
    private void noteOnCommitments() {
      long noted =
          commitments.entrySet().stream()
              .filter(e -> !e.getValue().isEmpty())
              .map(Map.Entry::getKey)
              .filter(key -> WeeklyCommitment.isLiftable(key.block().reason()))
              .map(CommitmentKey::teacher)
              .distinct()
              .count();
      if (noted > 0) {
        warnings.add(
            "Заетост с бележка при "
                + noted
                + (noted == 1 ? " преподавател" : " преподаватели")
                + ": бележката може да иска тези часове, вместо да ги забранява. Прегледайте ги в"
                + " „Преподаватели“.");
      }
    }

    private WeeklyCommitment weekly(CommitmentKey key, Set<String> notes) {
      BlockedTime block = key.block();
      return new WeeklyCommitment(
          key.teacher(), block.day(), block.from(), block.to(), block.reason(), List.copyOf(notes));
    }

    // ---------------------------------------------------------------- one weekly class

    /** Rows that become one weekly class. */
    private final class Draft {
      private final String id;
      private final LessonType type;
      private final List<PkRow> rows = new ArrayList<>();
      private final Set<String> labels = new LinkedHashSet<>();

      Draft(String id, LessonType type) {
        this.id = id;
        this.type = type;
      }

      void add(PkRow row, String label) {
        rows.add(row);
        labels.add(label);
      }

      /**
       * The sessions of a part-time class (R9): one 3-hour block per week of the rows' range (open
       * question R9a), for part-time groups; the date comes from the period, so weeks are not
       * clipped to the full-time term.
       */
      List<LessonSpec> toPartTimeSpecs(
          Teacher teacher, String language, String year, String semesterLabel) {
        String subject = name(rows.getFirst().getDiscipline());
        String what = subject + " (" + teacher.name() + ", задочно)";
        Set<StudentGroup> groups = new TreeSet<>();
        WeekSet weeks = new WeekSet(0);
        Set<String> roomIds = new LinkedHashSet<>();
        Set<String> roomTexts = new LinkedHashSet<>();
        boolean projector = false;
        boolean pc = false;
        for (PkRow row : rows) {
          String specialty = name(row.getSpecialnost()) + PART_TIME_SUFFIX;
          int rowCourse = course(row);
          Optional<GroupLabels.GroupLabel> label = GroupLabels.parse(row.getGroup());
          if (label.isEmpty()) {
            warnings.add("Неразпозната група '" + row.getGroup() + "': " + what);
          }
          label.ifPresent(l ->
              l.subgroups()
                  .forEach(sub ->
                      groups.add(
                          new StudentGroup(specialty, rowCourse, language, l.group(), sub))));
          Optional<WeekSet> rowWeeks = WeekRanges.parse(row.getWeeks());
          if (rowWeeks.isEmpty()) {
            warnings.add("Неразпознати седмици '" + row.getWeeks() + "' (приета 1): " + what);
          }
          weeks = weeks.union(rowWeeks.orElse(WeekSet.range(1, 1)));
          String roomText = text(row.getRoom()).replace('\n', ' ').trim();
          if (!roomText.isEmpty()) {
            roomTexts.add(roomText);
            RoomRequest request = roomNames.parse(roomText);
            roomIds.addAll(request.roomIds());
            request
                .unknown()
                .forEach(room -> warnings.add("Непозната зала '" + room + "': " + what));
          }
          projector |= yes(row.getMultimediaPC()) || yes(row.getMultimediaLaptop());
          pc |= yes(row.getMultimediaPC());
        }
        RoomType required = roomIds.isEmpty() ? RoomType.defaultFor(type) : null;
        int sessions = Math.max(1, weeks.weeks().size());
        List<LessonSpec> specs = new ArrayList<>();
        for (int session = 1; session <= sessions; session++) {
          specs.add(
              new LessonSpec(
                  id + "/s" + session,
                  subject,
                  teacher,
                  type,
                  List.copyOf(groups),
                  PART_TIME_HOURS,
                  WeekSet.fullTerm(),
                  WeekSet.fullTerm().lastWeek(),
                  Map.of(),
                  Math.max(1, groups.size()) * settings.subgroupSize(),
                  required,
                  roomIds,
                  projector,
                  pc,
                  String.join(", ", roomTexts),
                  semesterLabel,
                  year));
        }
        return specs;
      }

      LessonSpec toSpec(Teacher teacher, String language, String year, String semesterLabel) {
        PkRow first = rows.getFirst();
        String subject = name(first.getDiscipline());
        String what = subject + " (" + teacher.name() + ")";
        Map<StudentGroup, Integer> terms = new TreeMap<>();
        int course = 0;
        int lastWeek = 0;
        boolean maritime = false;
        boolean longClass = false;
        WeekSet weeks = new WeekSet(0);
        Set<String> roomIds = new LinkedHashSet<>();
        Set<String> roomTexts = new LinkedHashSet<>();
        boolean projector = false;
        boolean pc = false;
        boolean biweekly = false;
        for (PkRow row : rows) {
          String specialty = name(row.getSpecialnost());
          int rowCourse = course(row);
          course = Math.max(course, rowCourse);
          boolean rowMaritime = settings.isMaritime(specialty);
          int rowLastWeek = settings.lastWeek(rowCourse, rowMaritime);
          lastWeek = Math.max(lastWeek, rowLastWeek);
          maritime |= rowMaritime;
          longClass |= settings.isLongClass(specialty);
          biweekly |= settings.isBiweekly(specialty, rowCourse, subject, type);
          Optional<GroupLabels.GroupLabel> label = GroupLabels.parse(row.getGroup());
          if (label.isEmpty()) {
            warnings.add("Неразпозната група '" + row.getGroup() + "': " + what);
          }
          label.ifPresent(l ->
              l.subgroups()
                  .forEach(sub ->
                      terms.put(
                          new StudentGroup(specialty, rowCourse, language, l.group(), sub),
                          rowLastWeek)));
          Optional<WeekSet> rowWeeks = WeekRanges.parse(row.getWeeks());
          if (rowWeeks.isEmpty()) {
            warnings.add("Неразпознати седмици '" + row.getWeeks() + "' (приети 1-15): " + what);
          }
          weeks = weeks.union(rowWeeks.orElse(WeekSet.fullTerm()));
          String roomText = text(row.getRoom()).replace('\n', ' ').trim();
          if (!roomText.isEmpty()) {
            roomTexts.add(roomText);
            RoomRequest request = roomNames.parse(roomText);
            roomIds.addAll(request.roomIds());
            request
                .unknown()
                .forEach(room -> warnings.add("Непозната зала '" + room + "': " + what));
          }
          projector |= yes(row.getMultimediaPC()) || yes(row.getMultimediaLaptop());
          pc |= yes(row.getMultimediaPC());
        }
        weeks = termWeeks(weeks, lastWeek, maritime, what);
        Set<StudentGroup> groups = terms.keySet();
        Map<StudentGroup, Integer> shorterTerms = shorterTerms(terms, lastWeek, weeks, what);
        if (biweekly) {
          weeks = parity(weeks, groups, what);
        }
        RoomType required = roomIds.isEmpty() ? RoomType.defaultFor(type) : null;
        return new LessonSpec(
            id,
            subject,
            teacher,
            type,
            List.copyOf(groups),
            classLength(course, longClass),
            weeks,
            lastWeek,
            shorterTerms,
            Math.max(1, groups.size()) * settings.subgroupSize(),
            required,
            roomIds,
            projector,
            pc,
            String.join(", ", roomTexts),
            semesterLabel,
            year);
      }
    }
  }

  // ------------------------------------------------------------------ helpers

  private static Optional<LessonType> lessonType(String activity) {
    return switch (activity) {
      case "LECII" -> Optional.of(LessonType.LECTURE);
      case "LAB_UPRAJNENIQ" -> Optional.of(LessonType.LAB);
      case "SEM_UPRAJNENIQ" -> Optional.of(LessonType.SEMINAR);
      default -> Optional.empty();
    };
  }

  static String academicYear(@Nullable Integer year) {
    return year == null ? "" : year + "/" + (year + 1);
  }

  static String semester(@Nullable String semesterType) {
    if ("ZIMEN".equals(semesterType)) {
      return "ЗИМЕН";
    }
    if ("LETEN".equals(semesterType)) {
      return "ЛЕТЕН";
    }
    return semesterType == null ? "" : semesterType;
  }

  private static int course(PkRow row) {
    return row.getKurs() == null || row.getKurs().getInt() == null ? 1 : row.getKurs().getInt();
  }

  private static int code(@Nullable PkCodeText codeText, int fallback) {
    return codeText == null || codeText.getCode() == null ? fallback : codeText.getCode();
  }

  private static String name(@Nullable PkIdName idName) {
    return idName == null ? "" : text(idName.getName());
  }

  private static boolean yes(@Nullable String value) {
    return value != null && "да".equalsIgnoreCase(value.trim());
  }

  private static String text(@Nullable String value) {
    return value == null ? "" : value;
  }

  private static <T> List<T> nonNull(@Nullable List<T> list) {
    return list == null ? List.of() : list.stream().filter(Objects::nonNull).toList();
  }
}
