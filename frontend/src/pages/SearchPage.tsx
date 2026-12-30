import SearchIcon from '@mui/icons-material/Search';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  CircularProgress,
  Paper,
  Skeleton,
  Stack,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  api,
  ApiError,
  unwrap,
  type CalendarLink,
  type FilterOptions,
  type Sheet,
  type SheetQuery,
  type StudentExams,
  type Term,
  type TimeGrid,
  type TimetableStatus,
} from '../api/client';
import { CalendarLinkPanel } from '../components/CalendarLinkPanel';
import { CardProgress } from '../components/CardProgress';
import { CoverageNote } from '../components/CoverageNote';
import { FilterSelect } from '../components/FilterSelect';
import { DayView } from '../components/DayView';
import { SheetView } from '../components/SheetView';
import { StudentExamList } from '../components/StudentExamList';
import { TeacherWeek } from '../components/TeacherWeek';
import { WeekSwitcher } from '../components/WeekSwitcher';
import { groupCalendarKey } from '../lib/calendarKey';
import { addressFromQuery, hasFilter, queryFromAddress } from '../lib/address';
import { movedCount, publishedLine } from '../lib/earlierPlace';
import { describeError } from '../lib/errors';
import { pushEntry } from '../lib/historyEntry';
import { localDate, startWeek, teachingWeek } from '../lib/teachingWeek';
import { narrowedHint, WRAPPED_HINT } from '../lib/narrowedHint';
import { useFilterOptions } from '../lib/useFilterOptions';

/** Sheets shown at once; the rest come with "Покажи още". */
const PAGE = 10;

/** So long the found sheets wait for the term. After it the page shows the whole term, as when the call fails. */
export const TERM_LIMIT_MS = 5000;

const STUDY_FORMS: Record<string, string> = { FULL_TIME: 'редовно', PART_TIME: 'задочно' };

export const NOT_FOUND_NUMBER =
  'Няма публикуван разпис за този факултетен номер. Проверете номера или потърсете по специалност, курс и група.';
export const NOT_FOUND_FILTERS = 'Няма разписи с тези филтри. Махнете някой филтър или изберете друга стойност.';
/** Stands in the field for a teacher of whom only the id in the address is known. */
const UNNAMED_TEACHER = 'Избран преподавател';
const TOO_MANY = { 429: 'Твърде много опити за кратко време. Опитайте отново след минута.' };

type Teacher = FilterOptions['teachers'][number];

interface Props {
  runs: TimetableStatus[];
  /** False until the list of timetables has arrived the first time; until then nothing is said about it. */
  runsLoaded?: boolean;
  grid: TimeGrid;
  /** Why the list of timetables could not be loaded, if it could not. */
  loadError?: string;
}

/**
 * The calendar of a sheet's group, by the key the calendar export derives from the sheet key.
 * Names are not unique: part-time weeks and the language of a group are not in them.
 */
function groupCalendar(calendars: CalendarLink[] | undefined, sheet: Sheet): CalendarLink | undefined {
  if (!calendars?.length) return undefined;
  const key = groupCalendarKey(sheet.key);
  return calendars.find((c) => c.kind === 'GROUP' && c.key === key);
}

/**
 * The made-up faculty numbers of the example on the online version (#353), served by the client container as
 * /example.json once deploy/sample.sh published the sample. Anything else (404, the page itself, empty) is no example.
 */
export async function loadExampleNumbers(): Promise<string[]> {
  try {
    const response = await fetch(new Request('/example.json'));
    if (!response.ok) return [];
    const body = (await response.json()) as { facultyNumbers?: unknown };
    if (typeof body.facultyNumbers !== 'string') return [];
    return body.facultyNumbers.split(',').map((n) => n.trim()).filter((n) => /^[0-9A-Z]{4,20}$/.test(n));
  } catch {
    return [];
  }
}

const isNotFound = (e: unknown) => e instanceof ApiError && e.status === 404;

/** The newest published timetable: the one visitors search. */
function newestPublished(runs: TimetableStatus[]): TimetableStatus | undefined {
  return runs
    .filter((r) => r.publication === 'PUBLISHED')
    .sort((a, b) => (b.publishedAt ?? b.createdAt ?? '').localeCompare(a.publishedAt ?? a.createdAt ?? ''))[0];
}

function pageAddress(query: SheetQuery): string {
  const { pathname, hash } = globalThis.location;
  return `${pathname}${addressFromQuery(query)}${hash || '#search'}`;
}

/** Tidies the address of the present entry; a new entry would delete the way "forward". */
function tidyAddress(query: SheetQuery) {
  // The state holds the number of the entry (historyEntry.ts).
  globalThis.history.replaceState(globalThis.history.state, '', pageAddress(query));
}

/**
 * Public start page (F10–F12): a visitor finds the own timetable by faculty number or by filters,
 * reads it as a grid or, on a phone, by day, and subscribes to its calendar. The filters live in
 * the address so a link can be shared, and each change of them is a new entry in the history, so "back" undoes it
 * (#699); the faculty number is in neither.
 * The sheets show one teaching week, at first the one of today, or the whole term (F4, F6).
 */
export function SearchPage({ runs, runsLoaded = true, grid, loadError }: Props) {
  const theme = useTheme();
  const narrow = useMediaQuery(theme.breakpoints.down('md'));
  const run = newestPublished(runs);
  const runId = run?.id;
  const hasRun = run !== undefined;

  const [query, setQuery] = useState<SheetQuery>(() => queryFromAddress(globalThis.location.search));
  const { options, whole, error: filtersError } = useFilterOptions(runId, query);
  /** The chosen teacher as an answer named them last, so the name stays when a later answer leaves them out (#555). */
  const [knownTeacher, setKnownTeacher] = useState<Teacher>();
  const [visible, setVisible] = useState(PAGE);
  // What the sheets are asked with, a new object for every change: also a return to a former filter is a new request.
  const [request, setRequest] = useState({ runId, query });
  if (request.runId !== runId || request.query !== query) {
    setRequest({ runId, query });
    setVisible(PAGE);
  }
  /** The last answer with its request: it is shown only while that is the present one (#519). */
  const [answer, setAnswer] = useState<{ request: typeof request; sheets?: Sheet[]; error?: string }>();
  const { sheets, error } = answer?.request === request ? answer : {};
  const loading = !!runId && hasFilter(query) && answer?.request !== request;

  const [number, setNumber] = useState('');
  const [student, setStudent] = useState<{ timetableId: string; sheets: Sheet[] }>();
  /** The exams of the student, or why they could not be loaded; undefined also when the server knows none. */
  const [exams, setExams] = useState<{ found: StudentExams } | { error: string }>();
  const [numberError, setNumberError] = useState<string>();
  const [numberMissing, setNumberMissing] = useState(false);
  const [looking, setLooking] = useState(false);
  const countRef = useRef<HTMLParagraphElement>(null);
  const examsRef = useRef<HTMLHeadingElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const [minHeight, setMinHeight] = useState<number>();

  /** The calendars, or why they could not be loaded, with the timetable they belong to. */
  const [calendarAnswer, setCalendarAnswer] = useState<{ runId: string; links?: CalendarLink[]; error?: string }>();
  const [examples, setExamples] = useState<string[]>([]);
  /** Undefined while it loads, null when it cannot be had. */
  const [term, setTerm] = useState<Term | null>();
  /** The week chosen with ‹ ›; until then it is the week of today. */
  const [chosenWeek, setChosenWeek] = useState<number>();
  const [wholeTerm, setWholeTerm] = useState(false);
  const calendarRun = student?.timetableId ?? runId;
  const { links: calendars, error: calendarsError } =
    calendarRun && calendarAnswer?.runId === calendarRun ? calendarAnswer : {};

  useEffect(() => tidyAddress(query), [query]);

  useEffect(() => {
    if (!runId) return;
    let current = true;
    void loadExampleNumbers().then((n) => current && setExamples(n));
    return () => {
      current = false;
    };
  }, [runId]);

  useEffect(() => {
    if (!hasRun) return;
    let current = true;
    // Only the first of answer, failure and time limit counts: a later one would move what the visitor reads (D9.2).
    const settle = (result: Term | null) => {
      if (!current) return;
      current = false;
      clearTimeout(limit);
      setTerm(result);
    };
    const limit = setTimeout(() => settle(null), TERM_LIMIT_MS);
    api
      .GET('/api/term')
      .then((r) => settle(unwrap(r)))
      // design D8.1 exception: without the term the page shows the whole term, and the search works as before.
      .catch(() => settle(null));
    return () => {
      current = false;
      clearTimeout(limit);
    };
  }, [hasRun]);

  // Without the old result or message the page can be too short for its scroll position, and the browser would move it
  // (#552). So call this before either is removed: the page keeps the height down to the lower edge of the screen,
  // until the next lookup brings its result into view.
  const holdPage = useCallback(
    () =>
      setMinHeight(
        pageRef.current && globalThis.scrollY > 0
          ? Math.ceil(globalThis.innerHeight - pageRef.current.getBoundingClientRect().top)
          : undefined,
      ),
    [],
  );

  /** Shows the sheets of these filters instead of what a lookup by number brought. */
  const showQuery = useCallback(
    (next: SheetQuery) => {
      holdPage();
      setStudent(undefined);
      setExams(undefined);
      setNumberError(undefined);
      setQuery(next);
    },
    [holdPage],
  );

  useEffect(() => {
    const onPop = () => {
      const { hash, search } = globalThis.location;
      // On the way to another tab this page closes; it must not search once more before.
      if (!hash || hash === '#search') showQuery(queryFromAddress(search));
    };
    globalThis.addEventListener('popstate', onPop);
    return () => globalThis.removeEventListener('popstate', onPop);
  }, [showQuery]);

  useEffect(() => {
    const { runId, query } = request;
    if (!runId || !hasFilter(query)) return;
    let current = true;
    api
      .GET('/api/timetables/{timetableId}/sheets', { params: { path: { timetableId: runId }, query } })
      .then((r) => current && setAnswer({ request, sheets: unwrap(r) }))
      .catch((e: unknown) => current && setAnswer({ request, error: describeError(e) }));
    return () => {
      current = false;
    };
  }, [request]);

  useEffect(() => {
    if (!calendarRun) return;
    let current = true;
    api
      .GET('/api/timetables/{timetableId}/calendars', { params: { path: { timetableId: calendarRun } } })
      .then((r) => current && setCalendarAnswer({ runId: calendarRun, links: unwrap(r) }))
      // Without calendars the timetable is still readable; a message takes the place of the links.
      .catch((e: unknown) => current && setCalendarAnswer({ runId: calendarRun, error: describeError(e) }));
    return () => {
      current = false;
    };
  }, [calendarRun]);

  // The sheets wait for the term, so they do not appear with the whole term first and change under the reader (D9.2).
  const termPending = term === undefined && (hasRun || (!runsLoaded && !loadError));

  // The found timetable lies below the filters, on a phone outside the screen (#552). Every lookup makes a new
  // object, so the same number asked again also comes into view. Without `behavior` the page jumps: no motion.
  useEffect(() => {
    if (!student || termPending) return;
    countRef.current?.focus({ preventScroll: true });
    void countRef.current?.scrollIntoView?.({ block: 'start' });
  }, [student, termPending]);

  // Exams without a timetable (part-time students) are below the filters too, so they come into view the same way.
  useEffect(() => {
    if (student || !exams || !('found' in exams)) return;
    examsRef.current?.focus({ preventScroll: true });
    void examsRef.current?.scrollIntoView?.({ block: 'start' });
  }, [student, exams]);

  const named = useMemo(() => {
    const chosen = (t: Teacher) => t.id === query.teacher;
    return options?.teachers.find(chosen) ?? whole?.teachers.find(chosen);
  }, [options, whole, query.teacher]);
  if (named && (named.id !== knownTeacher?.id || named.name !== knownTeacher.name)) setKnownTeacher(named);
  const teacherId = query.teacher;
  const teacherName = named?.name ?? (knownTeacher?.id === teacherId ? knownTeacher?.name : undefined) ?? UNNAMED_TEACHER;
  // The same object until the teacher or the name changes: a new value takes away what the visitor types in the field.
  const teacher = useMemo(
    () => (teacherId ? { id: teacherId, name: teacherName } : null),
    [teacherId, teacherName],
  );
  // A chosen teacher missing from the newest answer is still offered, so the field shows it and can be cleared (F11).
  const teachers = useMemo(() => {
    const offered = options?.teachers ?? [];
    return teacher && !offered.some((t) => t.id === teacher.id) ? [...offered, teacher] : offered;
  }, [options, teacher]);
  const teacherCalendar = query.teacher
    ? calendars?.find((c) => c.kind === 'TEACHER' && c.key === `teacher-${query.teacher}`)
    : undefined;

  const choose = (patch: SheetQuery) => {
    const next = { ...query, ...patch };
    // Here and not in the function given to `setQuery`: React may call that one twice, which would make two entries.
    if (addressFromQuery(next) !== addressFromQuery(query)) pushEntry(pageAddress(next));
    showQuery(next);
  };

  const lookUp = async (event: FormEvent) => {
    event.preventDefault();
    const facultyNumber = number.trim();
    if (!facultyNumber) {
      setNumberMissing(true);
      return;
    }
    setLooking(true);
    holdPage();
    setNumberError(undefined);
    setExams(undefined);
    const params = { path: { facultyNumber } };
    const [timetable, studentExams] = await Promise.allSettled([
      api.GET('/api/students/{facultyNumber}/timetable', { params }).then((r) => unwrap(r)),
      api.GET('/api/students/{facultyNumber}/exams', { params }).then((r) => unwrap(r)),
    ]);
    if (timetable.status === 'fulfilled') {
      setMinHeight(undefined);
      setStudent({ timetableId: timetable.value.timetableId, sheets: timetable.value.sheets });
    } else {
      // Again, because the user can have scrolled while the answer was on its way.
      holdPage();
      setStudent(undefined);
      setNumberError(isNotFound(timetable.reason) ? NOT_FOUND_NUMBER : describeError(timetable.reason, TOO_MANY));
    }
    if (studentExams.status === 'fulfilled') setExams({ found: studentExams.value });
    // Without exams for the number the result of the timetable speaks for itself.
    else if (!isNotFound(studentExams.reason)) setExams({ error: describeError(studentExams.reason, TOO_MANY) });
    setLooking(false);
  };

  const weekNumber = useMemo(
    () => chosenWeek ?? (term ? startWeek(term, localDate(new Date())) : undefined),
    [chosenWeek, term],
  );
  // The same object until the week changes, so the sheets are not computed again on every render (Q005).
  const week = useMemo(
    () => (term && weekNumber !== undefined && !wholeTerm ? teachingWeek(term, weekNumber) : undefined),
    [term, weekNumber, wholeTerm],
  );

  const found = student?.sheets ?? sheets;
  const shown = termPending ? undefined : found;
  const waitsForTerm = termPending && !!found?.length;
  // The sheets of the server hold only the classes of the chosen teacher; those of a student hold every teacher.
  const byTeacher = !student && !!query.teacher;
  const teacherSheets = byTeacher && shown?.length ? shown : undefined;
  // The line of the count keeps its place while the sheets load, so the switcher below it does not move (D9.2).
  const countPending = hasRun && !student && !byTeacher && hasFilter(query) && !error && (!sheets || waitsForTerm);

  // Once per answer, over all sheets found and not only those drawn or of the week (Q005).
  const moved = useMemo(() => movedCount(found ?? []), [found]);
  // A student can have another timetable than the newest one; without its status nothing is said about it.
  const publishedText = publishedLine(student ? runs.find((r) => r.id === student.timetableId) : run, moved);
  const published = publishedText && !!shown?.length && (
    <Typography variant="body2">{publishedText}</Typography>
  );

  // One message in the card that found the timetables, not one in the card of each of them.
  const calendarsMessage = calendarsError && !!shown?.length && (
    <Alert severity="error" sx={{ mt: 2 }}>
      Адресите на календарите не могат да бъдат заредени. {calendarsError}
    </Alert>
  );
  const listError = runs.length === 0 ? loadError : undefined;

  const select = (label: string, key: keyof SheetQuery, values: (string | number)[] | undefined, all: (string | number)[] | undefined, names?: Record<string, string>, minWidth?: number) => (
    <FilterSelect
      label={label}
      value={query[key]}
      values={values}
      total={all?.length}
      names={names}
      minWidth={minWidth}
      onChange={(v) => choose({ [key]: v === undefined ? undefined : key === 'course' ? Number(v) : v })}
    />
  );

  const switcher = run && term !== null && (
    <WeekSwitcher
      term={term}
      week={weekNumber}
      wholeTerm={wholeTerm}
      onWeek={setChosenWeek}
      onWholeTerm={setWholeTerm}
    />
  );

  const examSection = exams && (
    <Paper sx={{ p: 2 }}>
      <Typography
        ref={examsRef}
        tabIndex={-1}
        variant="h6"
        component="h2"
        gutterBottom
        sx={{ scrollMarginTop: (t) => t.spacing(2) }}
      >
        Моите изпити
      </Typography>
      {'found' in exams ? (
        <StudentExamList exams={exams.found.exams} calendars={exams.found.calendars} today={localDate(new Date())} />
      ) : (
        <Alert severity="warning">Изпитите не могат да бъдат заредени. {exams.error}</Alert>
      )}
    </Paper>
  );

  return (
    <Stack ref={pageRef} spacing={3} sx={{ maxWidth: 1400, mx: 'auto' }} style={{ minHeight }}>
      <Typography variant="h5" component="h1">
        Намерете своя разпис
      </Typography>
      <Paper sx={{ p: 2, position: 'relative' }}>
        {!run && !runsLoaded && !listError && <CardProgress label="Зареждане на разписите" />}
        <Box component="form" onSubmit={(e) => void lookUp(e)} noValidate>
          <Typography variant="h6" component="h2" gutterBottom>
            По факултетен номер
          </Typography>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: { md: 'flex-start' } }}>
            <TextField
              size="small"
              label="Факултетен номер"
              value={number}
              onChange={(e) => {
                setNumber(e.target.value);
                setNumberMissing(false);
              }}
              error={numberMissing}
              helperText={numberMissing ? 'Въведете факултетния си номер.' : undefined}
              autoComplete="off"
              slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 40 } }}
            />
            {/* design D7.3 exception: enabled while the field is empty, so a visitor who presses it reads what is missing. */}
            <Button
              type="submit"
              variant="contained"
              startIcon={looking ? <CircularProgress size={16} color="inherit" aria-label="Търсене" /> : <SearchIcon />}
              disabled={looking}
            >
              Покажи разписа
            </Button>
          </Stack>
        </Box>
        {numberError && (
          <Alert severity={numberError === NOT_FOUND_NUMBER ? 'info' : 'error'} sx={{ mt: 2 }}>
            {numberError}
          </Alert>
        )}
        {student && calendarsMessage}
        {listError && (
          <Alert severity="error" sx={{ mt: 2 }}>
            Разписите не могат да бъдат заредени. {listError}
          </Alert>
        )}
        {!run && runsLoaded && !listError && (
          <Alert severity="info" sx={{ mt: 2 }}>
            Все още няма публикуван разпис. Проверете отново по-късно.
          </Alert>
        )}
        {run && examples.length > 0 && (
          <Alert severity="info" role="note" aria-label="Примерен разпис" sx={{ mt: 2 }}>
            Това е пример: разписът е съставен от примерни данни на катедрата, а студентите и факултетните им номера
            са измислени. Опитайте с някой от номерата{' '}
            {examples.map((n, i) => (
              <span key={n}>
                {i > 0 && ', '}
                <Button size="small" sx={{ minWidth: 0, px: 0, py: 0.25, verticalAlign: 'baseline' }} onClick={() => {
                  setNumber(n);
                  setNumberMissing(false);
                }}>
                  {n}
                </Button>
              </span>
            ))}
            .
          </Alert>
        )}
      </Paper>
      {run && (
        <Paper sx={{ p: 2, position: 'relative' }}>
          {(loading || waitsForTerm || (!options && !filtersError)) && <CardProgress label="Зареждане на разписите" />}
          <Typography variant="h6" component="h2" gutterBottom>
            Или по специалност, курс и група
          </Typography>
          <CoverageNote departments={whole?.departments} />
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={2}
            useFlexGap
            sx={{ alignItems: { md: 'flex-start' }, flexWrap: 'wrap', '& > *': { maxWidth: '100%' } }}
          >
            {select('Специалност', 'specialty', options?.specialties, whole?.specialties)}
            {select('Курс', 'course', options?.courses, whole?.courses)}
            {select('Група', 'group', options?.groups, whole?.groups)}
            <Autocomplete
              size="small"
              sx={{ minWidth: { md: 260 } }}
              options={teachers}
              getOptionLabel={(t) => t.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              value={teacher}
              onChange={(_, t) => choose({ teacher: t?.id })}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Преподавател"
                  helperText={narrowedHint(options?.teachers.length, whole?.teachers.length, !!query.teacher)}
                  sx={WRAPPED_HINT}
                />
              )}
            />
            {select('Форма на обучение', 'studyForm', options?.studyForms, whole?.studyForms, STUDY_FORMS, 190)}
            {select('Учебна година', 'academicYear', options?.academicYears, whole?.academicYears)}
            {select('Факултет', 'faculty', options?.faculties, whole?.faculties)}
            {select('Катедра', 'department', options?.departments, whole?.departments)}
            {hasFilter(query) && (
              <Button onClick={() => choose({ specialty: undefined, course: undefined, group: undefined, teacher: undefined, studyForm: undefined, academicYear: undefined, faculty: undefined, department: undefined })}>
                Изчисти филтрите
              </Button>
            )}
          </Stack>
          {!student && !hasFilter(query) && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              Изберете поне един филтър. Адресът на страницата пази филтрите и може да бъде споделен.
            </Typography>
          )}
          {error && (
            <Alert severity="error" sx={{ mt: 2 }}>
              Разписите не могат да бъдат заредени. {error}
            </Alert>
          )}
          {filtersError && (
            <Alert severity="error" sx={{ mt: 2 }}>
              Филтрите не могат да бъдат обновени. {filtersError}
            </Alert>
          )}
          {!student && calendarsMessage}
          {!student && sheets?.length === 0 && (
            <Alert severity="info" sx={{ mt: 2 }}>
              {NOT_FOUND_FILTERS}
            </Alert>
          )}
        </Paper>
      )}
      {/* Without a timetable of the student, the sheets below belong to the filters. */}
      {!student && examSection}
      {byTeacher && switcher}
      {byTeacher && published}
      {teacherSheets && (
        <TeacherWeek sheets={teacherSheets} grid={grid} narrowed={hasFilter({ ...query, teacher: undefined })} week={week} />
      )}
      {!student && teacherCalendar && (
        <Paper sx={{ p: 2 }}>
          <Typography variant="h6" component="h2">
            Календар на преподавателя
          </Typography>
          <CalendarLinkPanel link={teacherCalendar} />
        </Paper>
      )}
      {teacherSheets && (
        <Typography variant="h6" component="h2">
          Разписи по групи
        </Typography>
      )}
      {countPending && (
        <Box aria-hidden>
          <Typography variant="body2">
            <Skeleton width="12em" />
          </Typography>
          {/* As high as the line to come, which takes two rows on a phone. */}
          {publishedText && (
            <Typography variant="body2">
              <Skeleton sx={{ transform: 'none' }}>
                <span>{publishedText}</span>
              </Skeleton>
            </Typography>
          )}
        </Box>
      )}
      {shown && shown.length > 0 && (
        <Box>
          <Typography
            ref={countRef}
            role="status"
            tabIndex={-1}
            variant="body2"
            color="text.secondary"
            sx={{ scrollMarginTop: (t) => t.spacing(2) }}
          >
            {shown.length === 1 ? 'Намерен е 1 разпис' : `Намерени са ${shown.length} разписа`}
            {shown.length > visible ? `, показани ${visible}` : ''}
            {student ? ' за вашата подгрупа. Календарът съдържа занятията на цялата група.' : '.'}
          </Typography>
          {!byTeacher && published}
        </Box>
      )}
      {/* Below the count, which a lookup by number brings to the top of the screen (#552). */}
      {!byTeacher && switcher}
      {shown?.slice(0, visible).map((sheet) => {
        const calendar = groupCalendar(calendars, sheet);
        return (
          <Paper key={sheet.key} sx={{ p: 2 }}>
            {narrow ? <DayView sheet={sheet} grid={grid} week={week} /> : <SheetView sheet={sheet} grid={grid} week={week} />}
            {calendar && <CalendarLinkPanel link={calendar} />}
          </Paper>
        );
      })}
      {shown && shown.length > visible && (
        <Button variant="outlined" onClick={() => setVisible((v) => v + PAGE)} sx={{ alignSelf: 'center' }}>
          Покажи още ({shown.length - visible} оставащи)
        </Button>
      )}
      {student && examSection}
    </Stack>
  );
}
