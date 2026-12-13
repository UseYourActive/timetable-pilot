# Feature spec: slice 1 — import, generate, view, export

Source: [docs/spec.md](../../spec.md). Requirements in EARS form; each acceptance criterion names
the test that proves it (`timetable-app/src/test/java/...` unless noted).

## Requirements (EARS)

| ID | Requirement |
| --- | --- |
| IMP-1 | When a perfokarta export is uploaded, the service shall store it and report teachers, perfokartas, rows, full-time and part-time rows, weekly classes, course projects, memberships and data warnings. |
| IMP-2 | The service shall treat rows of one union stream (perfokarta + `unionNumber` + activity) as one class. |
| IMP-3 | The service shall identify a subgroup by specialty, course, teaching language, group and subgroup. |
| IMP-4 | The service shall read `weeks` ranges, room spellings (Latin/Cyrillic lookalikes, several rooms, "Зала на X") and group labels. |
| IMP-5 | The service shall list course projects separately and shall not place them in the weekly grid. |
| IMP-6 | Where a row is part-time, the service shall count it and not plan it (slice 2). |
| GEN-1 | When generation is started, the service shall solve in the background within the requested time limit and report progress, score and unplaced classes. |
| GEN-2 | The service shall explain the score: every broken rule with its count and examples, hard rules first. |
| GEN-3 | While a run is solving, the user shall be able to stop it and keep the best solution. |
| R1–R13 | The planning rules of docs/spec.md, as listed below. |
| VIEW-1 | The service shall present one sheet per academic year, semester, course, stream, specialty and group, laid out as the official example. |
| VIEW-2 | The service shall filter sheets by teacher, specialty, course and group, and search them by free text. |
| EXP-1 | The service shall export the filtered sheets as a standalone HTML document in the same layout. |

## Acceptance criteria (Gherkin) and tests

```gherkin
Feature: Import
  Scenario: The sample export is imported                      # IMP-1
    Given data/ai-sit.json
    When it is uploaded
    Then 27 teachers, 49 perfokartas, 646 rows, 605 full-time, 41 part-time,
         232 course projects and 148 memberships are reported
    # DatasetsResourceTest.imports_the_sample_export, LessonAssemblerTest.SampleData.counts_match_the_spec
  Scenario: Union streams                                       # IMP-2
    # LessonAssemblerTest.SampleData.union_stream_is_one_lecture_for_every_listed_subgroup
    # LessonAssemblerTest.Synthetic.union_rows_of_different_activities_stay_apart
  Scenario: Composite group identity                            # IMP-3
    # LessonAssemblerTest.Synthetic.english_cohorts_are_different_students, LessonTest.student_group_identity_and_labels
  Scenario: Data quirks                                          # IMP-4
    # RoomNamesTest.*, ParsersTest.week_ranges, ParsersTest.group_labels
  Scenario: Course projects listed separately                    # IMP-5
    # LessonAssemblerTest.SampleData.course_projects_and_part_time_are_not_planned, SheetsTest.course_projects_have_their_own_cells
  Scenario: Part-time not planned                                 # IMP-6
    # LessonAssemblerTest.Synthetic.part_time_projects_and_unknown_activities

Feature: Generate
  Scenario: Generate and follow progress                          # GEN-1
    # TimetablesResourceTest.generation_finishes_with_every_class_placed, TimetableServiceIT (timetable-it)
  Scenario: Explain hard violations                                # GEN-2
    # ViolationExplainerTest.lists_hard_violations_first_with_readable_examples,
    # TimetablesResourceTest.no_grid_conflict_or_room_violations_remain
  Scenario: Stop early                                             # GEN-3
    # TimetablesResourceTest.a_run_can_be_stopped_early

Feature: Planning rules
  Scenario: R1 one repeating week, Mon–Fri, inside the grid
    # TimeGridTest.r1_classes_are_planned_monday_to_friday_at_period_starts, PlanningRulesTest.R1_TeachingWindow
  Scenario: R2 class length 2 hours for courses 1–3, 3 for course 4
    # LessonAssemblerTest.Rules.r2_class_length_by_course
  Scenario: R3 maritime: courses 3–4 take 3 hours, classes end by week 10
    # LessonAssemblerTest.Rules.r3_maritime_class_length, LessonAssemblerTest.SampleData.maritime_classes_end_by_week_10,
    # PlanningRulesTest.R3_MaritimeTerm
  Scenario: R4 maritime specialties are configured, matched by name
    # ParsersTest.r4_maritime_specialties_match_configured_names_and_prefixes
  Scenario: R5 no class between 12:45 and 13:30
    # PlanningRulesTest.R5_LunchBreak, TimeGridTest.r5_lunch_and_day_end_checks
  Scenario: R6 at most 6 academic hours per subgroup per day
    # PlanningRulesTest.R6_MaxDailyHours
  Scenario: R7 no day with lectures only
    # PlanningRulesTest.R7_NoLecturesOnlyDay
  Scenario: R8 sport is the last class of the day; empty sport input works
    # PlanningRulesTest.R8_SportLast, LessonAssemblerTest.Synthetic.r8_sport_input_is_optional_and_covers_both_subgroups
  Scenario: R9 part-time dates — slice 2
  Scenario: R10 no room, teacher or subgroup conflicts, odd/even weeks respected
    # PortedConstraintsTest.RoomConflict/TeacherConflict/StudentGroupConflict, PlanningRulesTest.R10_Conflicts
  Scenario: R11 fixed commitments block the teacher
    # PortedConstraintsTest.TeacherUnavailable, PlanningRulesTest.R11_FixedCommitments, ParsersTest.r11_weekly_membership_blocks_its_interval
  Scenario: R12 room capacity, type, named rooms and multimedia
    # PortedConstraintsTest.RoomCapacity/RoomTypeConstraint, PlanningRulesTest.R12_Rooms, ProblemBuilderTest
  Scenario: R13 few gaps for teachers and subgroups
    # PortedConstraintsTest.TeacherDayGaps/StudentGroupDayGaps, PlanningRulesTest.R13_Gaps

Feature: View and export
  Scenario: Official layout                                        # VIEW-1
    # SheetsTest.one_sheet_per_specialty_course_language_and_group, SheetsTest.lectures_span_both_subgroups_and_labs_sit_in_their_row,
    # SheetsTest.biweekly_classes_are_labelled_and_even_weeks_are_shaded, frontend SheetView.test.tsx
  Scenario: Search and filters                                     # VIEW-2
    # SheetsTest.filter_by_*, SheetsTest.free_text_search_matches_subject_teacher_room_or_specialty,
    # TimetablesResourceTest.search_and_filters_by_teacher_specialty_course_and_group
  Scenario: HTML export                                            # EXP-1
    # HtmlRendererTest.*, TimetablesResourceTest.html_export_in_the_official_layout
```

## AI Act and CRA notes

Slice 1 has no AI feature (the teacher-notes model arrives in slice 2). The service is internal
university software; Cyber Resilience Act scope to be confirmed before any distribution.
