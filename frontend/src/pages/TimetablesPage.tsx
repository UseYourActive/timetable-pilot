import DownloadIcon from '@mui/icons-material/Download';
import {
  Alert,
  Autocomplete,
  Button,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import {
  api,
  exportUrl,
  unwrap,
  type FilterOptions,
  type Sheet,
  type SheetQuery,
  type TimeGrid,
  type TimetableStatus,
} from '../api/client';
import { SheetView } from '../components/SheetView';
import { PublicationActions } from '../components/PublicationActions';
import { FilterSelect } from '../components/FilterSelect';
import { describeError } from '../lib/errors';
import { formatDateTime, publicationLabel } from '../lib/format';

/** Sheets shown at once; the rest come with "Покажи още". */
const PAGE = 10;

/** How the codes of the study form are shown; they are sent as they are. */
const STUDY_FORMS: Record<string, string> = { FULL_TIME: 'Редовно', PART_TIME: 'Задочно' };

interface Props {
  runs: TimetableStatus[];
  selectedRun?: string;
  onSelectRun: (id: string) => void;
  grid: TimeGrid;
  /** Staff and admin: drafts are listed too, with publish and cancel. */
  canPublish?: boolean;
  /** Why the list of timetables could not be loaded, if it could not. */
  loadError?: string;
  onChanged?: () => void;
}

/** View: the sheets of a generated timetable, with search and filters and the HTML export. */
export function TimetablesPage({ runs, selectedRun, onSelectRun, grid, canPublish = false, loadError, onChanged = () => undefined }: Props) {
  const [options, setOptions] = useState<FilterOptions>();
  const [query, setQuery] = useState<SheetQuery>({});
  const [text, setText] = useState('');
  const [sheets, setSheets] = useState<Sheet[]>();
  const [error, setError] = useState<string>();
  const [filtersError, setFiltersError] = useState<string>();
  const [visible, setVisible] = useState(PAGE);
  const run = runs.find((r) => r.id === selectedRun) ?? runs.find((r) => r.status !== 'FAILED');
  const runId = run?.id;

  useEffect(() => {
    const timer = setTimeout(() => setQuery((q) => ({ ...q, q: text || undefined })), 300);
    return () => clearTimeout(timer);
  }, [text]);

  // A new timetable has other values; the old ones must not be offered for it.
  useEffect(() => setOptions(undefined), [runId]);

  // The offered values shrink to those that still give a sheet with the filters already chosen.
  useEffect(() => {
    if (!runId) return;
    let current = true;
    setFiltersError(undefined);
    api
      .GET('/api/timetables/{timetableId}/filters', { params: { path: { timetableId: runId }, query } })
      .then((r) => current && setOptions(unwrap(r)))
      .catch((e: unknown) => current && setFiltersError(describeError(e)));
    return () => {
      current = false;
    };
  }, [runId, query]);

  useEffect(() => setVisible(PAGE), [runId, query]);

  useEffect(() => {
    if (!runId) return;
    setError(undefined);
    void api
      .GET('/api/timetables/{timetableId}/sheets', {
        params: { path: { timetableId: runId }, query },
      })
      .then((r) => setSheets(unwrap(r)))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [runId, query, run?.status, run?.score === undefined || run?.score === null]);

  const teacher = useMemo(
    () => options?.teachers.find((t) => t.id === query.teacher) ?? null,
    [options, query.teacher],
  );

  const select = (label: string, key: keyof SheetQuery, values: (string | number)[] | undefined, names?: Record<string, string>) => (
    <FilterSelect
      label={label}
      value={query[key]}
      values={values}
      names={names}
      onChange={(v) => setQuery((q) => ({ ...q, [key]: v === undefined ? undefined : key === 'course' ? Number(v) : v }))}
    />
  );

  if (runs.length === 0 && loadError) {
    return <Alert severity="error">Разписите не могат да бъдат заредени. {loadError}</Alert>;
  }
  if (runs.length === 0 && !canPublish) {
    return <Alert severity="info">Все още няма публикувани разписи. Проверете отново по-късно.</Alert>;
  }
  if (runs.length === 0) {
    return <Alert severity="info">Няма генерирани разписи. Импортирайте данни и стартирайте генериране.</Alert>;
  }

  return (
    <Stack spacing={2}>
      <Paper sx={{ p: 2 }}>
        {/* On a phone every field takes the full width, so a long run name cannot widen the page. */}
        <Stack
          direction={{ xs: 'column', md: 'row' }}
          spacing={2}
          useFlexGap
          sx={{ alignItems: { xs: 'stretch', md: 'center' }, flexWrap: 'wrap', '& > *': { maxWidth: '100%' } }}
        >
          <TextField
            select
            size="small"
            label="Разпис"
            value={runId ?? ''}
            onChange={(e) => onSelectRun(e.target.value)}
            sx={{ minWidth: { md: 260 } }}
          >
            {runs
              .filter((r) => r.status !== 'FAILED')
              .map((r) => (
                <MenuItem key={r.id} value={r.id}>
                  {formatDateTime(r.createdAt)} — {r.score ?? 'генерира се'}
                  {publicationLabel(r) ? ` (${publicationLabel(r)})` : ''}
                </MenuItem>
              ))}
          </TextField>
          {run && <PublicationActions run={run} canPublish={canPublish} onChanged={onChanged} />}
          <Autocomplete
            size="small"
            sx={{ minWidth: { md: 280 } }}
            options={options?.teachers ?? []}
            getOptionLabel={(t) => t.name}
            value={teacher}
            onChange={(_, t) => setQuery((q) => ({ ...q, teacher: t?.id }))}
            renderInput={(params) => <TextField {...params} label="Преподавател" />}
          />
          {select('Специалност', 'specialty', options?.specialties)}
          {select('Курс', 'course', options?.courses)}
          {select('Група', 'group', options?.groups)}
          {select('Форма на обучение', 'studyForm', options?.studyForms, STUDY_FORMS)}
          {select('Учебна година', 'academicYear', options?.academicYears)}
          {select('Катедра', 'department', options?.departments)}
          {select('Факултет', 'faculty', options?.faculties)}
          <TextField
            size="small"
            label="Търсене (предмет, зала, преподавател)"
            value={text}
            onChange={(e) => setText(e.target.value)}
            sx={{ minWidth: 280 }}
          />
          {runId && (
            <Button
              variant="outlined"
              startIcon={<DownloadIcon />}
              href={exportUrl(runId, query)}
              target="_blank"
              rel="noopener"
            >
              HTML експорт
            </Button>
          )}
        </Stack>
      </Paper>
      {run?.status === 'SOLVING' && !run.score && (
        <Alert severity="info">
          Първоначално подреждане на {run.lessons} занятия… При голям обем (цял университет) това отнема 1–3
          минути; страницата се обновява сама.
        </Alert>
      )}
      {run?.status === 'SOLVING' && run.score && (
        <Alert severity="info">Разписът още се генерира: показва се най-доброто решение досега.</Alert>
      )}
      {error && <Alert severity="error">{error}</Alert>}
      {filtersError && <Alert severity="error">Филтрите не могат да бъдат обновени. {filtersError}</Alert>}
      {sheets && (
        <Typography variant="body2" color="text.secondary">
          {sheets.length} разписа{sheets.length > visible ? `, показани ${visible}` : ''} — филтрирайте по
          преподавател, специалност, курс, група, форма на обучение, учебна година, катедра или факултет
        </Typography>
      )}
      {sheets?.length === 0 && <Alert severity="info">Няма разписи, отговарящи на търсенето.</Alert>}
      {sheets?.slice(0, visible).map((sheet) => (
        <Paper key={sheet.key} sx={{ p: 2 }}>
          <SheetView sheet={sheet} grid={grid} />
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
