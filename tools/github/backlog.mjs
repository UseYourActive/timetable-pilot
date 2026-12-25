// The initial tickets. Afterwards GitHub is the source of truth; this file only seeds it.
export const MILESTONES = [
  ['M0 Foundation', 'Process, CI, agents, docs site'],
  ['M1 Annotation architecture', 'Panache, one class per constraint, export service, containers'],
  ['M2 Access and publishing', 'Authentication service, roles, draft to published'],
  ['M3 Editing', 'Move, pin and re-solve'],
  ['M4 Exams', 'Regular and resit exam schedules'],
  ['M5 Search and calendars', 'Faculty number, filters, iCalendar'],
  ['M6 Part-time and preferences', 'Dated planning, teacher preferences'],
  ['History', 'Work finished before tickets existed'],
];

const t = (key, milestone, role, priority, title, goal, criteria, deps = [], docs = '') =>
  ({ key, milestone, role, priority, title, goal, criteria, deps, docs });

export const TICKETS = [
  t('panache-settings', 1, 'backend-developer', 1, 'Settings and rooms through Panache', 'ADR 0007. First step away from jOOQ: `SettingsStore` and `RoomCatalog` use Panache repositories.', ['Hibernate ORM runs in `validate` mode and Flyway still owns the schema', 'Both stores keep their public methods and behaviour', 'Existing tests pass unchanged', '`ArchitectureTest` keeps JPA classes out of `entity` packages']),
  t('panache-rest', 1, 'backend-developer', 1, 'Datasets and timetables through Panache; remove jOOQ', 'ADR 0007. Finish the move: `DatasetStore`, `TimetableStore`.', ['JSONB columns are read and written unchanged', 'Listing datasets does not load the source documents', 'jOOQ, its code generation and `JooqProducer` are gone from build, code and scripts', 'Existing tests pass unchanged'], ['panache-settings'], 'architecture/README.md'),
  t('strategy', 1, 'solver-engineer', 1, 'One class per constraint', 'ADR 0008, Q003. The 17 rules become `PlanningConstraint` implementations that are found automatically.', ['The provider contains no rule', 'A test fails if a `Rule` has no implementation or two', 'Adding a constraint touches no existing constraint class, shown by a test-only example', 'All ConstraintVerifier tests still pass', 'Score on the sample at the same time limit is not worse; both numbers in the PR']),
  t('outbox', 1, 'backend-developer', 1, 'Planning-finished event', 'ADR 0009. Saving a result also writes an event row, in one transaction.', ['A finished run writes exactly one event; a failed run none', 'If saving fails, there is no event', 'Events survive a restart'], ['panache-rest'], 'architecture/flows.md'),
  t('export-service', 1, 'backend-developer', 1, 'Export service with HTML exporter', 'ADR 0009, F12. A new Quarkus module `timetable-export` picks up events; exporters observe a CDI event.', ['A finished run leads to a stored HTML file without any call from the server', 'Each event is handled once, also with two instances running', 'One failing exporter does not stop the others', 'The HTML equals the current layout', 'Adding an exporter changes no existing class'], ['outbox'], 'architecture/model.c4'),
  t('compose', 1, 'backend-developer', 1, 'Docker Compose for the whole system', 'Every module is its own container (annotation, part III).', ['`docker compose up` starts client, server, export and PostgreSQL with health checks', 'The client image serves the built app and forwards `/api`', 'Data survives `docker compose down` and `up`', 'CI starts the stack and runs the smoke checks', 'The release workflow publishes every image'], ['export-service']),
  t('daily-limit', 1, 'solver-engineer', 2, 'Daily-hours limit per specialty and course', 'Rule R6 (6 hours a day) cannot be met by 16 subgroups: their official load is above 30 hours a week. Keep R6 hard, with a configurable higher limit for listed programmes.', ['The default stays 6 hours', 'Programmes above 30 hours a week are listed in configuration with their own limit', 'The explanation shows the limit that applied', 'Whole-university score before and after in the PR'], ['strategy']),
  t('design-review', 1, 'architect', 2, 'arc42 architecture chapters', 'The thesis needs a complete architecture description.', ['Context, building blocks, runtime, deployment and cross-cutting chapters exist and match the code', 'Each links its LikeC4 view or Mermaid diagram'], ['compose'], 'architecture/'),
  t('keycloak', 2, 'backend-developer', 1, 'Keycloak realm as code', 'ADR 0010, F14.', ['Compose starts Keycloak with roles `admin` and `staff`', 'Local test users exist only in the development realm', 'No password in Git that is valid outside local development'], ['compose']),
  t('auth-service', 2, 'backend-developer', 1, 'Authentication service', 'ADR 0010, F14. New module `timetable-auth`: login, refresh, logout, role assignment.', ['Wrong credentials give 401 without saying which part was wrong', 'Repeated failures are rate-limited', 'Only administrators assign roles', 'Tokens and passwords never appear in logs'], ['keycloak'], 'architecture/model.c4'),
  t('authorization', 2, 'backend-developer', 0, 'Protect the REST API', 'Q004, F14.', ['Every endpoint is tested as anonymous, staff and administrator', 'A test fails when a new endpoint has no access rule', 'Only published timetables are visible without login'], ['auth-service', 'publishing']),
  t('publishing', 2, 'backend-developer', 1, 'Draft, published and cancelled timetables', 'F2, F14. State diagram in architecture/flows.md.', ['Only the allowed transitions work; others give 409', 'Publishing and cancelling record who and when', 'A cancelled timetable disappears from public view but is kept'], ['panache-rest']),
  t('login-ui', 2, 'frontend-developer', 1, 'Login, roles and publishing in the UI', 'F14, F2.', ['Staff can log in, publish and cancel', 'Visitors see published timetables without login', 'Actions a role may not do are not shown', 'An expired session leads to login and back'], ['authorization']),
  t('edit-api', 3, 'backend-developer', 1, 'Move a class by hand', 'F2, F15.', ['Changing time or room returns the new score and the rules it breaks', 'A preview does not save', 'Two people editing the same class: the second gets 409'], ['publishing']),
  t('pinning', 3, 'solver-engineer', 1, 'Pin classes and re-solve the rest', 'F2.', ['Pinned classes never move', 'Re-solving starts from the current timetable', 'Classes without a reason to move mostly stay; the PR reports how many moved'], ['edit-api']),
  t('edit-ui', 3, 'frontend-developer', 2, 'Edit the timetable in the grid', 'F2, F15.', ['Classes move by drag and drop and by keyboard', 'Broken rules are shown before saving', 'The last change can be undone'], ['pinning', 'login-ui']),
  t('rules-ui', 3, 'frontend-developer', 2, 'Constraint configuration view', 'F3. Levels and weights stay in the configuration file; the UI shows the active values.', ['Every rule is listed with level, weight and description', 'Values come from the API, not from the client code'], ['strategy']),
  t('exam-adr', 4, 'architect', 0, 'Exam planning model', 'F8, F9. Decide entities, time grid, input format and how the solver is shared with weekly planning.', ['An accepted ADR', 'A feature spec with rules, levels and default weights', 'A synthetic input example, clearly marked as synthetic, because no real exam data exists yet']),
  t('exam-solver', 4, 'solver-engineer', 0, 'Generate exam schedules', 'F8. Regular and resit exams.', ['Minimum days between two exams of a group, set separately for full-time and part-time', 'No exam on non-teaching days', 'Room, teacher and group conflicts are hard rules', 'Resits come after the regular exam', 'The synthetic example solves to 0 hard within 60 s'], ['exam-adr', 'strategy']),
  t('exam-preferences', 4, 'solver-engineer', 1, 'Teacher preferences for exams', 'F9.', ['Preferred and unwanted days and hours lower or raise the score', 'The explanation names the ignored preferences'], ['exam-solver']),
  t('exam-api', 4, 'backend-developer', 1, 'Exam schedule API and storage', 'F8, F13, F14, F15.', ['Generate, read, publish and explain work as for weekly timetables', 'Access rules are tested for every role'], ['exam-solver', 'publishing']),
  t('exam-ui', 4, 'frontend-developer', 1, 'Exam schedule screens', 'F8, F9.', ['Session dates and minimum gaps can be set', 'The schedule is shown per group and per teacher', 'Broken rules are explained'], ['exam-api', 'login-ui']),
  t('icalendar', 5, 'backend-developer', 1, 'iCalendar exporter', 'F12, RFC 5545.', ['Every, odd and even week classes appear on the right dates', 'Times are right across the daylight saving change', 'Holidays have no classes', 'A subscription link stays the same after re-publishing', 'Files pass an RFC 5545 parser'], ['export-service', 'publishing']),
  t('students', 5, 'backend-developer', 1, 'Timetable by faculty number', 'F10. No student list exists, so use a documented import format with synthetic data.', ['A faculty number returns that student\'s published timetable', 'Only the group is stored with the number, no names', 'Unknown numbers and rate limits do not reveal which numbers exist'], ['publishing', 'panache-rest']),
  t('filters', 5, 'backend-developer', 1, 'All filters in the API', 'F11: specialty, course, study form, academic year, teacher, department, faculty.', ['Each filter and combinations are tested', 'The available values come from the data'], ['panache-rest']),
  t('search-ui', 5, 'frontend-developer', 1, 'Public search and calendar links', 'F10, F11, F12.', ['Visitors find a timetable by faculty number or filters', 'Filters are kept in the address, so links can be shared', 'Google Calendar, Outlook and Teams instructions', 'Works at phone width'], ['students', 'filters', 'icalendar', 'login-ui']),
  t('part-time', 6, 'solver-engineer', 1, 'Part-time planning between dates', 'Rule R9. Layout: docs/reference part-time examples.', ['Classes are planned on dates in a chosen period', 'Holidays are free', '3-hour blocks and break times follow the official sheets'], ['strategy', 'panache-rest']),
  t('non-teaching', 6, 'backend-developer', 1, 'Academic calendar', 'F6. Holidays and non-teaching days.', ['Staff can enter them', 'Nothing dated is planned or exported on them'], ['authorization']),
  t('availability', 6, 'solver-engineer', 1, 'Teacher availability and preferences', 'F6. Structured days and hours, entered by staff; free-text notes are not interpreted.', ['Unavailable is hard, preferred is soft, both configurable', 'The explanation names the ignored preferences'], ['strategy', 'authorization']),
  t('ui-speed-test', 6, 'test-writer', 2, 'Automatic check for Q005', 'The view speed target has no automated test.', ['Playwright opens 182 sheets and measures the first 10', 'CI fails above the limit, with a margin that avoids flaky results'], ['compose']),
  t('benchmark', 1, 'solver-engineer', 2, 'Solver benchmark', 'Q001. Compare solver changes fairly.', ['One command solves the sample with fixed seeds and prints hard and soft scores', 'It runs on PRs that change planning code and comments the comparison', 'It finishes within 5 minutes']),
];

const h = (title, summary, commits) => ({ title, summary, commits });
export const HISTORY = [
  h('Set up the project and its rules', 'Repository, reference data, plan.', ['08a6aad']),
  h('Backend skeleton, API contract and rules R1-R13', 'Quarkus modules, OpenAPI contract, planning model, import, sheets and HTML export.', ['2ea9b4b']),
  h('Test levels and coverage gate', 'Unit, ConstraintVerifier, component and black-box tests; 90% coverage gate.', ['536ff54']),
  h('Web client for import, generation and timetables', 'React and Material UI, filters, HTML export.', ['f4806e9']),
  h('Local environment and first summary', 'Ports, Dev Services, documentation.', ['27fed74']),
  h('Analyse the official timetables', '298 published sheets compared with the rules; questions answered.', ['af4aa8c', 'a26ad94', '67066cf', 'd851fe0', '9dcf1cf', '191bee8', '61dd974', 'e8dbbf2']),
  h('Class length, final year, start times and alternate weeks', 'Rules corrected after the analysis.', ['8886656']),
  h('Substitutes for dated absences and the university-wide dataset', 'One-off absences no longer block the week.', ['1cf3c39', 'ed60edf', '5404fff']),
  h('First teaching day as a setting', 'Settings screen and API.', ['dd174c4']),
  h('Timetable view froze on large data', 'Bug. Plain table cells and paging instead of 18,600 styled components.', ['da5af7a', '453daef']),
  h('Faster solving for the whole university', 'Timeslot first, then room; time rules count a class once it has a time.', ['8eef2d8', '0205eb8']),
  h('R7 and R8 as weighted preferences', 'Hard rules only where the university requires them; 3-hour classes only for one specialty.', ['bde57e4', '149b561', '9db26f8']),
];
