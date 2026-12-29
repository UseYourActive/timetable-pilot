import DownloadIcon from '@mui/icons-material/Download';
import {
  Alert,
  Autocomplete,
  Button,
  CircularProgress,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import {
  api,
  exportHtml,
  unwrap,
  type DatasetSummary,
  type FilterOptions,
  type RoomOption,
  type Sheet,
  type SheetQuery,
  type TimeGrid,
  type TimetableStatus,
} from '../api/client';
import { CancelledClasses } from '../components/CancelledClasses';
import { CardProgress } from '../components/CardProgress';
import { CoverageNote } from '../components/CoverageNote';
import { MovePanel, useLessonEditor } from '../components/LessonEditor';
import { OutdatedWarning } from '../components/OutdatedWarning';
import { SheetView } from '../components/SheetView';
import { PublicationActions } from '../components/PublicationActions';
import { FilterSelect } from '../components/FilterSelect';
import { hasFilter } from '../lib/address';
import { describeError } from '../lib/errors';
import { ROOM_TYPES, timetableLabel } from '../lib/format';
import { narrowedHint, WRAPPED_HINT } from '../lib/narrowedHint';
import { useFilterOptions } from '../lib/useFilterOptions';

/** Sheets shown at once; the rest come with "Покажи още". */
const PAGE = 10;

/** Milliseconds the `blob:` URL of an export lives; the tab has loaded it by then. */
const EXPORT_URL_LIFETIME = 60_000;

/** Text of the new tab while the export loads, so a slow export does not look like a broken page. */
const EXPORT_LOADING_TEXT = 'Зареждане на експорта…';

/**
 * Writes the loading text into the tab opened for the export. The tab is a same-origin
 * `about:blank`, so its document can be written; when the browser refuses, the tab stays blank.
 */
function showLoading(tab: Window | null) {
  try {
    if (!tab?.document?.body) return;
    tab.document.title = EXPORT_LOADING_TEXT;
    tab.document.body.textContent = EXPORT_LOADING_TEXT;
  } catch {
    // The tab is not ours to write into; it only stays blank until the export arrives.
  }
}

/** How the codes of the study form are shown; they are sent as they are. */
const STUDY_FORMS: Record<string, string> = { FULL_TIME: 'Редовно', PART_TIME: 'Задочно' };

/** Text that breaks into lines, also inside a file name without spaces. */
const WRAPPED = { whiteSpace: 'normal', overflowWrap: 'anywhere' };

type Teacher = FilterOptions['teachers'][number];

interface Props {
  runs: TimetableStatus[];
  /** The imported data, for the names staff read; visitors get none. */
  datasets?: Pick<DatasetSummary, 'id' | 'name'>[];
  /** False until the datasets have arrived; staff see the timetables together with the names of their data. */
  datasetsLoaded?: boolean;
  /** Why the datasets could not be loaded, if they could not. */
  datasetsError?: string;
  /** False until the list of timetables has arrived; until then the page does not say that there is none. */
  runsLoaded?: boolean;
  selectedRun?: string;
  onSelectRun: (id: string) => void;
  grid: TimeGrid;
  /** Staff and admin: drafts are listed too, with publish and cancel. */
  canPublish?: boolean;
  /** Why the list of timetables could not be loaded, if it could not. */
  loadError?: string;
  onChanged?: () => void;
  /** Reads the list of timetables again; rejects when that fails, so the editor can say so. */
  onReload?: () => Promise<void>;
}

/** View: the sheets of a generated timetable, with search and filters and the HTML export. */
export function TimetablesPage({
  runs,
  datasets,
  datasetsLoaded = true,
  datasetsError,
  runsLoaded = true,
  selectedRun,
  onSelectRun,
  grid,
  canPublish = false,
  loadError,
  onChanged = () => undefined,
  onReload = () => Promise.resolve(),
}: Props) {
  const [query, setQuery] = useState<SheetQuery>({});
  const [text, setText] = useState('');
  // The chosen room: its sheet is shown instead of the sheets of the groups (#185).
  const [room, setRoom] = useState<RoomOption>();
  const roomId = room?.id;
  // The sheets with the timetable and room they belong to, so they are never shown under the name of another one.
  const [answer, setAnswer] = useState<{ runId: string; roomId?: string; sheets: Sheet[] }>();
  // The chosen teacher as last offered, so it stays shown when a narrowed /filters answer leaves it out.
  const [chosenTeacher, setChosenTeacher] = useState<Teacher>();
  const [visible, setVisible] = useState(PAGE);
  // The names of the data come after the timetables: staff wait for both, so the fields move only once (D9.2).
  const namesPending = canPublish && runs.length > 0 && !datasetsLoaded && !loadError;
  const listed = namesPending ? [] : runs.filter((r) => r.status !== 'FAILED');
  const run = namesPending ? undefined : (runs.find((r) => r.id === selectedRun) ?? listed[0]);
  const runId = run?.id;
  const sheets = answer?.runId === runId && answer?.roomId === roomId ? answer?.sheets : undefined;
  // A run without a score is still being solved; the sheets are read again once it has one.
  const unscored = run?.score === undefined || run?.score === null;
  const { options, whole, error: filtersError, loading: filtersLoading } = useFilterOptions(runId, query, unscored);
  // Read the sheets again after a change by hand.
  const [reload, setReload] = useState(0);
  const status = run?.status;
  // What the sheets are asked with, a new object for every change: also a return to a former timetable is a new request.
  const [request, setRequest] = useState({ runId, roomId, query, status, unscored, reload });
  const sameList = request.runId === runId && request.roomId === roomId && request.query === query;
  if (!sameList || request.status !== status || request.unscored !== unscored || request.reload !== reload) {
    setRequest({ runId, roomId, query, status, unscored, reload });
    if (!sameList) setVisible(PAGE);
  }
  /** The last request that has ended; while it is not the present one, the sheets are loading. */
  const [ended, setEnded] = useState<{ request: typeof request; error?: string }>();
  const sheetsLoading = !!runId && ended?.request !== request;
  const error = ended?.request === request ? ended.error : undefined;
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string>();

  /**
   * Opens the HTML export in a new tab. The tab is opened during the click, so popup blockers let
   * it through, and gets the export as a `blob:` URL once it has loaded with the login token.
   */
  async function exportToTab(timetableId: string) {
    const tab = globalThis.open('', '_blank');
    showLoading(tab);
    setExporting(true);
    setExportError(undefined);
    try {
      const blob = await exportHtml(timetableId, query);
      const url = URL.createObjectURL(blob);
      if (tab) tab.location.href = url;
      else globalThis.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), EXPORT_URL_LIFETIME);
    } catch (e) {
      tab?.close();
      setExportError(describeError(e));
    } finally {
      setExporting(false);
    }
  }
  // Only a solved draft can be changed, and only by staff (#163).
  // The sheet of a room is only read; classes are moved on the sheets of their groups.
  const editable = !roomId && canPublish && run?.status === 'SOLVED' && run.publication === 'DRAFT';
  const editor = useLessonEditor({
    run,
    grid,
    sheets,
    enabled: editable,
    onSaved: () => {
      setReload((n) => n + 1);
      onChanged();
    },
    onReload: () => {
      setReload((n) => n + 1);
      return onReload();
    },
    onSolving: (started) => {
      onChanged();
      onSelectRun(started.id);
    },
  });

  useEffect(() => {
    const typed = text || undefined;
    // The same query object when the text is the same: a new one would read everything again and drop the answer on its way.
    const timer = setTimeout(() => setQuery((q) => (q.q === typed ? q : { ...q, q: typed })), 300);
    return () => clearTimeout(timer);
  }, [text]);

  useEffect(() => {
    const { runId, roomId, query } = request;
    if (!runId) return;
    let current = true;
    const path = { timetableId: runId };
    const read =
      roomId === undefined
        ? api.GET('/api/timetables/{timetableId}/sheets', { params: { path, query } })
        : api.GET('/api/timetables/{timetableId}/room-sheets', { params: { path, query: { room: roomId } } });
    void read
      .then((r) => {
        if (!current) return;
        setAnswer({ runId, roomId, sheets: unwrap(r) });
        setEnded({ request });
      })
      .catch((e: unknown) => current && setEnded({ request, error: describeError(e) }));
    return () => {
      current = false;
    };
  }, [request]);

  const teacher = useMemo(
    () =>
      options?.teachers.find((t) => t.id === query.teacher) ??
      (chosenTeacher?.id === query.teacher ? chosenTeacher : undefined) ??
      null,
    [options, query.teacher, chosenTeacher],
  );
  // A chosen teacher missing from the newest answer is still offered, so it can be seen and cleared.
  const teachers = useMemo(() => {
    const offered = options?.teachers ?? [];
    return teacher && !offered.some((t) => t.id === teacher.id) ? [...offered, teacher] : offered;
  }, [options, teacher]);
  // As the teacher: a room that another timetable does not have stays shown, so it can be cleared.
  const rooms = useMemo(() => {
    const offered = options?.rooms ?? [];
    return room && !offered.some((r) => r.id === room.id) ? [...offered, room] : offered;
  }, [options, room]);
  const loading = sheetsLoading || filtersLoading || namesPending || (runs.length === 0 && !runsLoaded);

  const select = (
    label: string,
    key: keyof SheetQuery,
    values: (string | number)[] | undefined,
    all: (string | number)[] | undefined,
    names?: Record<string, string>,
    minWidth?: number,
  ) => (
    <FilterSelect
      label={label}
      value={query[key]}
      values={values}
      total={all?.length}
      names={names}
      minWidth={minWidth}
      onChange={(v) => setQuery((q) => ({ ...q, [key]: v === undefined ? undefined : key === 'course' ? Number(v) : v }))}
    />
  );

  const clearFilters = () => {
    setChosenTeacher(undefined);
    setRoom(undefined);
    setText('');
    // The same object when only text was typed that is not in the query yet: nothing has to be read again.
    setQuery((q) => (hasFilter(q) || q.q ? {} : q));
  };

  const title = (
    <Typography variant="h6" component="h1" gutterBottom>
      Преглед на разписите
    </Typography>
  );

  const outdated = run && loadError && !datasetsError;

  if (!run && loadError) {
    return (
      <Paper sx={{ p: 2 }}>
        {title}
        <Alert severity="error">Разписите не могат да бъдат заредени. {loadError}</Alert>
      </Paper>
    );
  }
  // While the list loads, the fields are already there under a loading bar, so nothing moves later (D9.2).
  // A list with failed runs only has nothing to show either.
  if (!run && !namesPending && (runs.length > 0 || runsLoaded)) {
    return (
      <Paper sx={{ p: 2 }}>
        {title}
        <Alert severity="info">
          {canPublish
            ? 'Няма генерирани разписи. Импортирайте данни и стартирайте генериране.'
            : 'Все още няма публикувани разписи. Проверете отново по-късно.'}
        </Alert>
      </Paper>
    );
  }

  return (
    <Stack spacing={3} aria-busy={loading}>
      <Paper sx={{ p: 2, position: 'relative' }}>
        {loading && <CardProgress label="Разписите се зареждат" />}
        {title}
        <CoverageNote departments={whole?.departments} />
        {/* On a phone every field takes the full width, so a long run name cannot widen the page. */}
        <Stack
          direction={{ xs: 'column', md: 'row' }}
          spacing={2}
          useFlexGap
          sx={{ alignItems: { xs: 'stretch', md: 'flex-start' }, flexWrap: 'wrap', '& > *': { maxWidth: '100%' } }}
        >
          <TextField
            select
            size="small"
            label="Разпис"
            value={runId ?? ''}
            onChange={(e) => onSelectRun(e.target.value)}
            // A fixed width beside the other fields, so a name does not push them aside when it arrives (D9.2).
            // A long name wraps instead of being cut off; `&&` wins over the nowrap of the Select.
            sx={{ width: { md: 440 }, '&& .MuiSelect-select': WRAPPED }}
          >
            {listed.map((r) => (
              <MenuItem key={r.id} value={r.id} sx={WRAPPED}>
                {timetableLabel(r, canPublish, datasets)}
              </MenuItem>
            ))}
          </TextField>
          {run && <PublicationActions run={run} canPublish={canPublish} onChanged={onChanged} />}
          <Autocomplete
            size="small"
            sx={{ minWidth: { md: 280 } }}
            options={teachers}
            getOptionLabel={(t) => t.name}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            noOptionsText="Няма преподаватели"
            value={teacher}
            onChange={(_, t) => {
              setChosenTeacher(t ?? undefined);
              setQuery((q) => ({ ...q, teacher: t?.id }));
            }}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Преподавател"
                helperText={narrowedHint(options?.teachers.length, whole?.teachers.length, !!query.teacher)}
                sx={WRAPPED_HINT}
              />
            )}
          />
          <Autocomplete
            size="small"
            sx={{ minWidth: { md: 280 } }}
            options={rooms}
            getOptionLabel={(r) => r.id}
            renderOption={({ key, ...props }, r) => (
              <li key={key} {...props}>
                {`${r.id} — ${ROOM_TYPES[r.type]}, ${r.capacity} места`}
              </li>
            )}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            noOptionsText="Няма зали"
            value={room ?? null}
            onChange={(_, r) => setRoom(r ?? undefined)}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Зала"
                helperText={room && 'Показва се само разписът на залата; другите филтри и експортът не важат за него'}
                sx={WRAPPED_HINT}
              />
            )}
          />
          {select('Специалност', 'specialty', options?.specialties, whole?.specialties)}
          {select('Курс', 'course', options?.courses, whole?.courses)}
          {select('Група', 'group', options?.groups, whole?.groups)}
          {select('Форма на обучение', 'studyForm', options?.studyForms, whole?.studyForms, STUDY_FORMS, 190)}
          {select('Учебна година', 'academicYear', options?.academicYears, whole?.academicYears)}
          {select('Катедра', 'department', options?.departments, whole?.departments)}
          {select('Факултет', 'faculty', options?.faculties, whole?.faculties)}
          <TextField
            size="small"
            label="Търсене (предмет, зала, преподавател)"
            value={text}
            onChange={(e) => setText(e.target.value)}
            sx={{ minWidth: { xs: 280, md: 330 } }}
          />
          {runId && (
            <Button
              variant="outlined"
              startIcon={
                exporting ? (
                  <CircularProgress size={16} color="inherit" aria-label="Експортиране" />
                ) : (
                  <DownloadIcon />
                )
              }
              onClick={() => void exportToTab(runId)}
              // The export has only the sheets of the groups (#185).
              disabled={exporting || !!room}
            >
              HTML експорт
            </Button>
          )}
          {/* Last, so no field moves when it appears (D9.2). */}
          {(hasFilter(query) || text !== '' || room) && <Button onClick={clearFilters}>Изчисти филтрите</Button>}
        </Stack>
        {/* When only the datasets failed, the timetables are up to date and the message below says what is missing. */}
        {outdated && <OutdatedWarning reason={loadError} sx={{ mt: 2 }} />}
        {datasetsError && (
          <Alert severity="error" sx={{ mt: 2 }}>
            Имената на данните не могат да бъдат заредени. {datasetsError}
          </Alert>
        )}
        {exportError && (
          <Alert severity="error" onClose={() => setExportError(undefined)} sx={{ mt: 2 }}>
            Експортът не може да бъде зареден. {exportError}
          </Alert>
        )}
        {/* Without a connection nobody knows whether it is still being generated. */}
        {run?.status === 'SOLVING' && !outdated && (
          <Alert severity="info" sx={{ mt: 2 }}>
            {run.score
              ? 'Разписът още се генерира: показва се най-доброто решение досега.'
              : `Първоначално подреждане на ${run.lessons} занятия… При голям обем (цял университет) това отнема 1–3 минути; страницата се обновява сама.`}
          </Alert>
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
        {!error && !sheetsLoading && sheets?.length === 0 && (
          <Alert severity="info" sx={{ mt: 2 }}>
            {room
              ? `В този разпис няма зала ${room.id}. Изберете друга зала или изчистете полето „Зала“.`
              : 'Няма разписи, отговарящи на търсенето. Махнете някой филтър или потърсете друго.'}
          </Alert>
        )}
      </Paper>
      {/* The key gives every timetable a card of its own, so a late answer never reaches the card of another one. */}
      {canPublish && run?.status === 'SOLVED' && (run.publication === 'PUBLISHED' || run.publication === 'DRAFT') && (
        <CancelledClasses key={run.id} run={run} grid={grid} onChanged={() => setReload((n) => n + 1)} />
      )}
      {!room && sheets && sheets.length > 0 && (
        <Typography variant="body2" color="text.secondary">
          {sheets.length === 1 ? '1 разпис' : `${sheets.length} разписа`}
          {sheets.length > visible ? `, показани ${visible}` : ''} — филтрирайте по
          преподавател, специалност, курс, група, форма на обучение, учебна година, катедра или факултет
        </Typography>
      )}
      {editable && <MovePanel editor={editor} grid={grid} />}
      {sheets?.slice(0, visible).map((sheet) => (
        <Paper key={sheet.key} sx={{ p: 2 }}>
          {/* A part-time sheet has dated days; a move by hand sets a weekday, so only weekly sheets are edited. */}
          <SheetView sheet={sheet} grid={grid} editing={sheet.days.some((d) => d.date) ? undefined : editor.editing} />
        </Paper>
      ))}
      {sheets && sheets.length > visible && (
        <Button variant="outlined" onClick={() => setVisible((v) => v + PAGE)} sx={{ alignSelf: 'center' }}>
          Покажи още ({sheets.length - visible} оставащи)
        </Button>
      )}
    </Stack>
  );
}
