import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import StopIcon from '@mui/icons-material/Stop';
import {
  Alert,
  Button,
  LinearProgress,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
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
import { formatDateTime, progress, statusLabel } from '../lib/format';

interface Props {
  datasets: DatasetSummary[];
  runs: TimetableStatus[];
  selectedRun?: string;
  onSelectRun: (id: string) => void;
  onChanged: () => void;
}

/** Generate: start solving, follow progress and the score, see the broken rules explained. */
export function GeneratePage({ datasets, runs, selectedRun, onSelectRun, onChanged }: Props) {
  const [datasetId, setDatasetId] = useState<string>('');
  const [seconds, setSeconds] = useState(60);
  const [error, setError] = useState<string>();
  const [violations, setViolations] = useState<ConstraintViolation[]>();
  const [substitutions, setSubstitutions] = useState<Schemas['SubstitutionNeed'][]>();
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
    if (!run || run.status === 'FAILED') return;
    void api
      .GET('/api/timetables/{timetableId}/substitutions', { params: { path: { timetableId: run.id } } })
      .then((r) => setSubstitutions(unwrap(r)))
      .catch(() => setSubstitutions(undefined));
    void api
      .GET('/api/timetables/{timetableId}/violations', { params: { path: { timetableId: run.id } } })
      .then((r) => setViolations(unwrap(r)))
      .catch(() => setViolations(undefined));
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
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function stop(id: string) {
    await api.POST('/api/timetables/{timetableId}/stop', { params: { path: { timetableId: id } } });
    onChanged();
  }

  return (
    <Stack spacing={3}>
      <Paper sx={{ p: 2 }}>
        <Typography variant="h6" gutterBottom>
          Генериране на разпис (редовно и задочно обучение)
        </Typography>
        <Typography variant="body2" color="text.secondary" gutterBottom>
          Задочните занятия се разпределят по дати в периода от „Настройки“: блокове 8:15–11:00 и
          14:15–17:00, без празниците и неделите.
        </Typography>
        {datasets.length === 0 ? (
          <Alert severity="info">Първо импортирайте перфокарти.</Alert>
        ) : (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: 'center' }}>
            <TextField
              select
              size="small"
              label="Данни"
              value={chosenDataset}
              onChange={(e) => setDatasetId(e.target.value)}
              sx={{ minWidth: 280 }}
            >
              {datasets.map((d) => (
                <MenuItem key={d.id} value={d.id}>
                  {d.name} ({d.lessons} седмични занятия
                  {d.partTimeRows ? `, ${d.partTimeRows} задочни реда` : ''})
                </MenuItem>
              ))}
            </TextField>
            <TextField
              size="small"
              type="number"
              label="Време (секунди)"
              value={seconds}
              onChange={(e) => setSeconds(Math.max(1, Math.min(3600, Number(e.target.value))))}
              sx={{ width: 160 }}
            />
            <Button variant="contained" startIcon={<PlayArrowIcon />} onClick={() => void start()}>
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
          <Table size="small">
            <TableHead>
              <TableRow>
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
        </Paper>
      )}

      {run && (
        <Paper sx={{ p: 2 }}>
          <Typography variant="h6" gutterBottom>
            Обяснение на оценката
          </Typography>
          {run.status === 'FAILED' && <Alert severity="error">{run.error}</Alert>}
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
