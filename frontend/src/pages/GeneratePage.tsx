import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import StopIcon from '@mui/icons-material/Stop';
import {
  Alert,
  Button,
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
import { SubstitutionsTable } from '../components/SubstitutionsTable';
import { ViolationsList } from '../components/ViolationsList';
import { describeError } from '../lib/errors';
import { formatDateTime, progress, statusLabel } from '../lib/format';

interface Props {
  datasets: DatasetSummary[];
  /** False until the first answer of the server for the datasets has come. */
  loaded?: boolean;
  /** Why the runs or datasets could not be loaded, in Bulgarian. */
  loadError?: string;
  runs: TimetableStatus[];
  selectedRun?: string;
  onSelectRun: (id: string) => void;
  onChanged: () => void;
}

/** Generate: start solving, follow progress and the score, see the broken rules explained. */
export function GeneratePage({
  datasets,
  loaded = true,
  loadError,
  runs,
  selectedRun,
  onSelectRun,
  onChanged,
}: Props) {
  const [datasetId, setDatasetId] = useState<string>('');
  const [seconds, setSeconds] = useState(60);
  const [error, setError] = useState<string>();
  const [violations, setViolations] = useState<ConstraintViolation[]>();
  const [substitutions, setSubstitutions] = useState<Schemas['SubstitutionNeed'][]>();
  const [violationsError, setViolationsError] = useState<string>();
  const [, setTick] = useState(0);
  const run = runs.find((r) => r.id === selectedRun);
  const chosenDataset = datasetId || datasets[0]?.id || '';

  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setViolations(undefined);
    setSubstitutions(undefined);
    setViolationsError(undefined);
    if (!run || run.status === 'FAILED') return;
    void api
      .GET('/api/timetables/{timetableId}/substitutions', { params: { path: { timetableId: run.id } } })
      .then((r) => setSubstitutions(unwrap(r)))
      .catch(() => setSubstitutions(undefined));
    void api
      .GET('/api/timetables/{timetableId}/violations', { params: { path: { timetableId: run.id } } })
      .then((r) => setViolations(unwrap(r)))
      .catch((e: unknown) => {
        setViolations(undefined);
        setViolationsError(`Обяснението не може да бъде заредено. ${describeError(e)}`);
      });
  }, [run?.id, run?.status, run?.score]);

  async function start() {
    setError(undefined);
    try {
      const started = unwrap(
        await api.POST('/api/timetables', { body: { datasetId: chosenDataset, timeLimitSeconds: seconds } }),
      );
      onSelectRun(started.id);
      onChanged();
    } catch (e) {
      setError(`Разписът не беше стартиран. ${describeError(e)}`);
    }
  }

  async function stop(id: string) {
    setError(undefined);
    try {
      unwrap(await api.POST('/api/timetables/{timetableId}/stop', { params: { path: { timetableId: id } } }));
      onChanged();
    } catch (e) {
      setError(`Разписът не беше спрян. ${describeError(e)}`);
    }
  }

  // While the datasets load, the row of fields is already there, disabled, so nothing moves when they come (D9.2).
  const loading = datasets.length === 0 && !loaded && !loadError;

  return (
    <Stack spacing={3}>
      <Paper sx={{ p: 2, position: 'relative', overflow: 'hidden' }}>
        {loading && (
          <LinearProgress
            aria-label="Зареждане на данните"
            sx={{ position: 'absolute', top: 0, left: 0, right: 0 }}
          />
        )}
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
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ alignItems: { xs: 'stretch', sm: 'center' } }}
          >
            <TextField
              select
              label="Данни"
              value={chosenDataset}
              disabled={loading}
              onChange={(e) => setDatasetId(e.target.value)}
              // A fixed width beside the other fields: the chosen name must not widen the select
              // and push them aside when the data arrives (D9.2); a longer name is cut off.
              sx={{ width: { sm: 280, md: 440 }, maxWidth: '100%' }}
            >
              {datasets.map((d) => (
                <MenuItem key={d.id} value={d.id}>
                  {d.name} ({d.lessons} седмични занятия
                  {d.partTimeRows ? `, ${d.partTimeRows} задочни реда` : ''})
                </MenuItem>
              ))}
            </TextField>
            <TextField
              type="number"
              label="Време (секунди)"
              value={seconds}
              disabled={loading}
              onChange={(e) => setSeconds(Math.max(1, Math.min(3600, Number(e.target.value))))}
              sx={{ width: 160 }}
            />
            <Button
              variant="contained"
              startIcon={<PlayArrowIcon />}
              disabled={loading}
              onClick={() => void start()}
            >
              Генерирай
            </Button>
          </Stack>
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
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox" />
                  <TableCell>Започнат</TableCell>
                  <TableCell>Състояние</TableCell>
                  <TableCell sx={{ width: 200 }}>Напредък</TableCell>
                  <TableCell>Оценка (твърди/меки)</TableCell>
                  <TableCell>Неразпределени</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {runs.map((r) => (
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
                    <TableCell>{r.unassigned ?? '—'}</TableCell>
                    <TableCell>
                      {r.status === 'SOLVING' && (
                        <Button size="small" startIcon={<StopIcon />} onClick={() => void stop(r.id)}>
                          Спри
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      )}

      {run && (
        <Paper sx={{ p: 2 }}>
          <Typography variant="h6" gutterBottom>
            Обяснение на оценката
          </Typography>
          {run.status === 'FAILED' && <Alert severity="error">{run.error}</Alert>}
          {run.status !== 'FAILED' && !violations && !violationsError && (
            <LinearProgress aria-label="Зареждане на обяснението" />
          )}
          {violationsError && <Alert severity="error">{violationsError}</Alert>}
          {violations && <ViolationsList violations={violations} />}
        </Paper>
      )}

      {run && substitutions && (
        <Paper sx={{ p: 2 }}>
          <Typography variant="h6" gutterBottom>
            Замествания (отсъствия с дати)
          </Typography>
          <SubstitutionsTable needs={substitutions} />
        </Paper>
      )}
    </Stack>
  );
}
