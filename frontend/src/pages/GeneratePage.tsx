import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import StopIcon from '@mui/icons-material/Stop';
import {
  Alert,
  Button,
  CircularProgress,
  LinearProgress,
  MenuItem,
  Paper,
  Radio,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useState } from 'react';
import {
  api,
  unwrap,
  type ConstraintViolation,
  type DatasetSummary,
  type Schemas,
  type TimetableStatus,
} from '../api/client';
import { ActionError } from '../components/ActionError';
import { CardProgress } from '../components/CardProgress';
import { ClassMatchesLine } from '../components/ClassMatchesLine';
import { OutdatedWarning } from '../components/OutdatedWarning';
import { SecondsField } from '../components/SecondsField';
import { useShowMore } from '../components/ShowMore';
import { SubstitutionsTable } from '../components/SubstitutionsTable';
import { ViolationsList } from '../components/ViolationsList';
import { describeError, describeRefusal } from '../lib/errors';
import { formatDateTime, progress, statusLabel, timetableLabel } from '../lib/format';
import { useRunDetail } from '../lib/runDetail';
import { startOptions } from '../lib/startFrom';
import { suggestedSeconds } from '../lib/suggestedSeconds';

interface Props {
  datasets: DatasetSummary[];
  /** False until the first answer of the server for the datasets has come. */
  loaded?: boolean;
  /** Why the runs or datasets could not be loaded, in Bulgarian. */
  loadError?: string;
  /** Set when only the datasets failed; the runs are up to date then. */
  datasetsError?: string;
  runs: TimetableStatus[];
  selectedRun?: string;
  onSelectRun: (id: string) => void;
  onChanged: () => void;
}

/** The value of „Празен разпис“ in „Започни от“: the run starts from nothing. */
const EMPTY = 'empty';

/** A long name wraps instead of being cut off, as in the select „Разпис“ (D10.1). */
const WRAPPED = { whiteSpace: 'normal', overflowWrap: 'anywhere' } as const;

/** With nothing to offer the field stays disabled, so its texts keep a contrast of 4.5:1 (WCAG 1.4.3, #897). */
const READABLE_DISABLED = {
  '& .MuiInputLabel-root.Mui-disabled': { color: 'text.secondary' },
  '&& .MuiSelect-select.Mui-disabled': { color: 'text.secondary', WebkitTextFillColor: 'currentcolor' },
} as const;

/** The answers about the shown run; an error stands next to the last good answer. */
interface Detail {
  violations: ConstraintViolation[];
  violationsError: string;
  substitutions: Schemas['SubstitutionNeed'][];
  substitutionsError: string;
}

/**
 * Why a run failed, for the planner. The server keeps the text of the exception, often English, so it is
 * not shown (design D8.2); only the restart, which the server names in Bulgarian, has its own sentence.
 */
function failedRun(reason: string | null | undefined): string {
  return reason === 'Прекъснато от рестарт'
    ? 'Генерирането беше прекъснато от рестарт на сървъра. Стартирайте го отново.'
    : 'Генерирането не успя заради грешка в сървъра. Стартирайте го отново; ако се повтори, проверете импортираните данни.';
}

/** Generate: start solving, follow progress and the score, see the broken rules explained. */
export function GeneratePage({
  datasets,
  loaded = true,
  loadError,
  datasetsError,
  runs,
  selectedRun,
  onSelectRun,
  onChanged,
}: Props) {
  const [datasetId, setDatasetId] = useState<string>('');
  /** What the planner typed, undefined inside while it is not a valid time; until then the suggestion counts. */
  const [typedTime, setTypedTime] = useState<{ seconds: number | undefined }>();
  const [error, setError] = useState<string>();
  const [stopError, setStopError] = useState<string>();
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState<string>();
  const { visible, more } = useShowMore(runs.length);
  const [, setTick] = useState(0);
  const run = runs.find((r) => r.id === selectedRun);
  // The run object is new on every poll; the details are read again only when one of these changes.
  const runId = run?.id;
  const runStatus = run?.status;
  const runScore = run?.score;
  const [{ violations, violationsError, substitutions, substitutionsError }, keep] = useRunDetail<Detail>(
    runStatus === 'FAILED' ? undefined : runId,
  );
  const chosenDataset = datasetId || datasets[0]?.id || '';
  const chosenData = datasets.find((d) => d.id === chosenDataset);
  const lessons = chosenData?.lessons;
  const suggestion = suggestedSeconds(lessons ?? 0);
  const seconds = typedTime ? typedTime.seconds : suggestion;
  /** The older timetable to continue from, with the data it was chosen for; undefined starts from nothing. */
  const [startFrom, setStartFrom] = useState<{ timetableId: string; datasetId: string }>();
  const options = startOptions(datasets, runs, chosenDataset);
  // Other data, or a list without the chosen timetable: back to „Празен разпис“, also when it is offered again later.
  if (
    startFrom &&
    (startFrom.datasetId !== chosenDataset || !options.some((o) => o.id === startFrom.timetableId))
  ) {
    setStartFrom(undefined);
  }

  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!runId || runStatus === 'FAILED') return;
    let current = true;
    void api
      .GET('/api/timetables/{timetableId}/substitutions', { params: { path: { timetableId: runId } } })
      .then((r) => current && keep(runId, { substitutions: unwrap(r), substitutionsError: undefined }))
      .catch(
        (e: unknown) =>
          current &&
          keep(runId, { substitutionsError: `Заместванията не могат да бъдат заредени. ${describeError(e)}` }),
      );
    void api
      .GET('/api/timetables/{timetableId}/violations', { params: { path: { timetableId: runId } } })
      .then((r) => current && keep(runId, { violations: unwrap(r), violationsError: undefined }))
      .catch(
        (e: unknown) =>
          current && keep(runId, { violationsError: `Обяснението не може да бъде заредено. ${describeError(e)}` }),
      );
    return () => {
      current = false;
    };
  }, [runId, runStatus, runScore, keep]);

  async function start() {
    if (starting || seconds === undefined) return;
    setError(undefined);
    setStarting(true);
    try {
      const started = unwrap(
        await api.POST('/api/timetables', {
          body: {
            datasetId: chosenDataset,
            timeLimitSeconds: seconds,
            ...(startFrom && { fromTimetableId: startFrom.timetableId }),
          },
        }),
      );
      onSelectRun(started.id);
      onChanged();
    } catch (e) {
      setError(`Разписът не беше стартиран. ${describeRefusal(e)}`);
    } finally {
      setStarting(false);
    }
  }

  async function stop(id: string) {
    setStopError(undefined);
    setStopping(id);
    try {
      unwrap(await api.POST('/api/timetables/{timetableId}/stop', { params: { path: { timetableId: id } } }));
      onChanged();
    } catch (e) {
      setStopError(`Разписът не беше спрян. ${describeError(e)}`);
    } finally {
      setStopping(undefined);
    }
  }

  // While the datasets load, the row of fields is already there, disabled, so nothing moves when they come (D9.2).
  const loading = datasets.length === 0 && !loaded && !loadError;

  return (
    <Stack spacing={3}>
      <Paper sx={{ p: 2, position: 'relative' }}>
        {loading && <CardProgress label="Зареждане на данните" />}
        <Typography variant="h6" gutterBottom>
          Генериране на разпис (редовно и задочно обучение)
        </Typography>
        <Typography variant="body2" color="text.secondary" gutterBottom>
          Задочните занятия се разпределят по дати в периода от „Настройки“: блокове 8:15–11:00 и
          14:15–17:00, без празниците и неделите.
        </Typography>
        {datasets.length === 0 && loadError ? (
          <Alert severity="error">Данните не могат да бъдат заредени. {loadError}</Alert>
        ) : datasets.length === 0 && !loading ? (
          <Alert severity="info">Първо импортирайте перфокарти.</Alert>
        ) : (
          <Stack
            component="form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void start();
            }}
            direction={{ xs: 'column', md: 'row' }}
            spacing={2}
            // At the top, so the row stays in place when the time shows its error.
            sx={{ alignItems: { xs: 'stretch', md: 'flex-start' } }}
          >
            <TextField
              select
              label="Данни"
              value={chosenDataset}
              disabled={loading}
              onChange={(e) => setDatasetId(e.target.value)}
              // A fixed width beside the other fields: the chosen name must not widen the select
              // and push them aside when the data arrives (D9.2); a longer name is cut off.
              sx={{ width: { md: 440 }, maxWidth: '100%' }}
            >
              {datasets.map((d) => (
                <MenuItem key={d.id} value={d.id}>
                  {d.name} ({d.lessons} седмични занятия
                  {d.partTimeRows ? `, ${d.partTimeRows} задочни реда` : ''})
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              label="Започни от"
              value={startFrom?.timetableId ?? EMPTY}
              disabled={loading || options.length === 0}
              onChange={(e) =>
                setStartFrom(
                  e.target.value === EMPTY ? undefined : { timetableId: e.target.value, datasetId: chosenDataset },
                )
              }
              sx={{ width: { md: 440 }, maxWidth: '100%', '&& .MuiSelect-select': WRAPPED, ...READABLE_DISABLED }}
            >
              <MenuItem value={EMPTY}>Празен разпис</MenuItem>
              {options.map((o) => (
                <MenuItem key={o.id} value={o.id} sx={WRAPPED}>
                  {timetableLabel(o, true, datasets)}
                </MenuItem>
              ))}
            </TextField>
            <SecondsField
              value={seconds}
              onChange={(typed) => setTypedTime({ seconds: typed })}
              disabled={loading}
              hint={lessons === undefined ? ' ' : `Предложено за ${lessons} занятия: ${suggestion / 60} мин`}
            />
            <Button
              type="submit"
              variant="contained"
              startIcon={starting ? <CircularProgress size={16} color="inherit" aria-label="Стартиране" /> : <PlayArrowIcon />}
              disabled={loading || starting || seconds === undefined}
              // The two selects give way on a narrow screen, not the button.
              sx={{ flexShrink: 0 }}
            >
              Генерирай
            </Button>
          </Stack>
        )}
        {startFrom && (
          <ClassMatchesLine
            timetableId={startFrom.timetableId}
            datasetId={startFrom.datasetId}
            partTime={(chosenData?.partTimeRows ?? 0) > 0}
          />
        )}
        {datasets.length > 0 && datasetsError && (
          <Alert severity="warning" sx={{ mt: 2 }}>
            Списъкът с данни не може да бъде обновен; показан е последният известен. {datasetsError}
          </Alert>
        )}
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </Paper>

      {runs.length > 0 && (
        <Paper sx={{ p: 2 }}>
          <Typography variant="h6" gutterBottom>
            Генерирани разписи
          </Typography>
          {/* When the datasets are missing or only they failed, the card above already gives the reason. */}
          {datasets.length > 0 && loadError && !datasetsError && <OutdatedWarning reason={loadError} sx={{ my: 2 }} />}
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox" />
                  <TableCell>Започнат</TableCell>
                  <TableCell>Състояние</TableCell>
                  <TableCell sx={{ width: 200 }}>Напредък</TableCell>
                  <TableCell>Оценка (твърди/меки)</TableCell>
                  <TableCell align="right">Неразпределени</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {runs.slice(0, visible).map((r) => (
                  <TableRow
                    key={r.id}
                    hover
                    selected={r.id === selectedRun}
                    onClick={() => onSelectRun(r.id)}
                    sx={{ cursor: 'pointer' }}
                  >
                    <TableCell padding="checkbox">
                      {/* The row answers a click; the radio makes the choice reachable by keyboard (WCAG 2.1.1). */}
                      <Radio
                        size="small"
                        name="run"
                        checked={r.id === selectedRun}
                        onChange={() => onSelectRun(r.id)}
                        onClick={(e) => e.stopPropagation()}
                        slotProps={{ input: { 'aria-label': `Разпис от ${formatDateTime(r.createdAt)}` } }}
                      />
                    </TableCell>
                    <TableCell>{formatDateTime(r.createdAt)}</TableCell>
                    <TableCell>{statusLabel(r)}</TableCell>
                    <TableCell>
                      <LinearProgress variant="determinate" value={progress(r)} aria-label="Напредък" />
                    </TableCell>
                    <TableCell>{r.score ?? '—'}</TableCell>
                    <TableCell align="right">{r.unassigned ?? '—'}</TableCell>
                    <TableCell>
                      {r.status === 'SOLVING' && (
                        <Button
                          size="small"
                          disabled={stopping === r.id}
                          startIcon={stopping === r.id ? <CircularProgress size={16} color="inherit" aria-label="Спиране" /> : <StopIcon />}
                          onClick={(e) => {
                            e.stopPropagation();
                            void stop(r.id);
                          }}
                        >
                          Спри
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          {more}
          {stopError && <ActionError>{stopError}</ActionError>}
        </Paper>
      )}

      {run && (
        <Paper sx={{ p: 2, position: 'relative' }}>
          {run.status !== 'FAILED' && !violations && !violationsError && (
            <CardProgress label="Зареждане на обяснението" />
          )}
          <Typography variant="h6" gutterBottom>
            Обяснение на оценката
          </Typography>
          {run.status === 'FAILED' && <Alert severity="error">{failedRun(run.error)}</Alert>}
          {violationsError && <Alert severity="error">{violationsError}</Alert>}
          {violations && <ViolationsList violations={violations} />}
        </Paper>
      )}

      {run && run.status !== 'FAILED' && (
        <Paper sx={{ p: 2, position: 'relative' }}>
          {!substitutions && !substitutionsError && <CardProgress label="Зареждане на заместванията" />}
          <Typography variant="h6" gutterBottom>
            Замествания (отсъствия с дати)
          </Typography>
          {substitutionsError && <Alert severity="error">{substitutionsError}</Alert>}
          {substitutions && <SubstitutionsTable needs={substitutions} />}
        </Paper>
      )}
    </Stack>
  );
}
