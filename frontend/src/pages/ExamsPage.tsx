import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import StopIcon from '@mui/icons-material/Stop';
import {
  Alert,
  Button,
  CircularProgress,
  LinearProgress,
  MenuItem,
  Paper,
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
import { useCallback, useEffect, useState } from 'react';
import { api, unwrap, type ConstraintViolation, type Schemas } from '../api/client';
import { ExamScheduleView } from '../components/ExamScheduleView';
import { ExamSessionForm } from '../components/ExamSessionForm';
import { PublicationActions } from '../components/PublicationActions';
import { ViolationsList } from '../components/ViolationsList';
import { describeError } from '../lib/errors';
import {
  examStatusLabel,
  FORM_LABEL,
  KIND_LABEL,
  shortDate,
  type ExamScheduleStatus,
  type ScheduledExam,
} from '../lib/exams';
import { formatDateTime, progress, publicationLabel } from '../lib/format';

type Session = Schemas['ExamSessionSummary'];

interface Props {
  /** Staff and admin enter, generate and publish sessions; visitors read published schedules. */
  staff: boolean;
}

/** Exam sessions (F8, F9): settings, generation, the schedule by date, broken rules, publication. */
export function ExamsPage({ staff }: Props) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [runs, setRuns] = useState<ExamScheduleStatus[]>();
  const [loadError, setLoadError] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const [sessionId, setSessionId] = useState('');
  const [seconds, setSeconds] = useState(60);
  const [startError, setStartError] = useState<string>();
  const [starting, setStarting] = useState(false);
  const [exams, setExams] = useState<ScheduledExam[]>();
  const [violations, setViolations] = useState<ConstraintViolation[]>();
  const [detailError, setDetailError] = useState<string>();
  const [, setTick] = useState(0);

  const refresh = useCallback(async () => {
    try {
      setRuns(unwrap(await api.GET('/api/exam-schedules', { params: { query: { includeCancelled: staff } } })));
      if (staff) setSessions(unwrap(await api.GET('/api/exam-sessions')));
      setLoadError(undefined);
    } catch (e) {
      setLoadError(describeError(e));
    }
  }, [staff]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const solving = runs?.some((r) => r.status === 'SOLVING') ?? false;
  useEffect(() => {
    if (!solving) return;
    const timer = setInterval(() => {
      setTick((t) => t + 1);
      void refresh();
    }, 2000);
    return () => clearInterval(timer);
  }, [solving, refresh]);

  const run = runs?.find((r) => r.id === selected) ?? runs?.[0];
  // The run object is new on every poll; the details are read again only when one of these changes.
  const runId = run?.id;
  const runStatus = run?.status;
  const runScore = run?.score;
  const sessionOf = (id: string) => sessions.find((s) => s.id === id);
  const chosenSession = sessionId || sessions[0]?.id || '';

  useEffect(() => {
    setExams(undefined);
    setViolations(undefined);
    setDetailError(undefined);
    if (!runId || runStatus === 'FAILED') return;
    const path = { examScheduleId: runId };
    api
      .GET('/api/exam-schedules/{examScheduleId}/exams', { params: { path } })
      .then((r) => setExams(unwrap(r)))
      .catch((e: unknown) => setDetailError(describeError(e)));
    if (staff) {
      api
        .GET('/api/exam-schedules/{examScheduleId}/violations', { params: { path } })
        .then((r) => setViolations(unwrap(r)))
        .catch((e: unknown) => setDetailError(describeError(e)));
    }
  }, [runId, runStatus, runScore, staff]);

  async function start() {
    setStartError(undefined);
    setStarting(true);
    try {
      const started = unwrap(
        await api.POST('/api/exam-schedules', { body: { sessionId: chosenSession, timeLimitSeconds: seconds } }),
      );
      setSelected(started.id);
      await refresh();
    } catch (e) {
      setStartError(describeError(e, { 404: 'Сесията не е намерена. Обновете страницата.' }));
    } finally {
      setStarting(false);
    }
  }

  async function stop(id: string) {
    try {
      unwrap(await api.POST('/api/exam-schedules/{examScheduleId}/stop', { params: { path: { examScheduleId: id } } }));
    } catch (e) {
      setStartError(describeError(e));
    }
    await refresh();
  }

  const runName = (r: ExamScheduleStatus) => {
    const s = sessionOf(r.sessionId);
    return s ? s.name : `Изпитен график от ${formatDateTime(r.finishedAt ?? r.createdAt)}`;
  };

  return (
    <Stack spacing={3}>
      {staff && (
        <Paper sx={{ p: 2 }}>
          <Typography variant="h6" component="h2" gutterBottom>
            Нова изпитна сесия
          </Typography>
          <ExamSessionForm
            onImported={(s) => {
              setSessionId(s.id);
              void refresh();
            }}
          />
        </Paper>
      )}

      {staff && (
        <Paper sx={{ p: 2 }}>
          <Typography variant="h6" component="h2" gutterBottom>
            Генериране на изпитен график
          </Typography>
          {sessions.length === 0 ? (
            <Alert severity="info">Първо импортирайте изпитна сесия.</Alert>
          ) : (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
              <TextField
                select
                size="small"
                label="Сесия"
                value={chosenSession}
                onChange={(e) => setSessionId(e.target.value)}
                sx={{ minWidth: 320 }}
              >
                {sessions.map((s) => (
                  <MenuItem key={s.id} value={s.id}>
                    {s.name} ({KIND_LABEL[s.kind]}, {FORM_LABEL[s.studyForm]}, {shortDate(s.firstDay)}–
                    {shortDate(s.lastDay)}, {s.exams} изпита)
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
              <Button
                variant="contained"
                disabled={starting}
                startIcon={starting ? <CircularProgress size={16} color="inherit" aria-label="Стартиране" /> : <PlayArrowIcon />}
                onClick={() => void start()}
              >
                Генерирай
              </Button>
            </Stack>
          )}
          {startError && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {startError}
            </Alert>
          )}
        </Paper>
      )}

      {loadError && <Alert severity="error">{loadError}</Alert>}
      {!runs && !loadError && <LinearProgress aria-label="Зареждане" />}
      {runs && runs.length === 0 && (
        <Alert severity="info">
          {staff ? 'Още няма изпитни графици. Импортирайте сесия и я генерирайте.' : 'Още няма публикувани изпитни графици.'}
        </Alert>
      )}

      {runs && runs.length > 0 && (
        <Paper sx={{ p: 2 }}>
          <Typography variant="h6" component="h2" gutterBottom>
            Изпитни графици
          </Typography>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>График</TableCell>
                  <TableCell>Състояние</TableCell>
                  {staff && <TableCell sx={{ width: 200 }}>Напредък</TableCell>}
                  {staff && <TableCell>Оценка (твърди/меки)</TableCell>}
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {runs.map((r) => (
                  <TableRow key={r.id} selected={r.id === run?.id}>
                    <TableCell>{runName(r)}</TableCell>
                    <TableCell>
                      {examStatusLabel(r)}
                      {publicationLabel(r) ? `, ${publicationLabel(r)!.toLowerCase()}` : ''}
                    </TableCell>
                    {staff && (
                      <TableCell>
                        <LinearProgress variant="determinate" value={progress(r)} aria-label={`Напредък ${progress(r)}%`} />
                      </TableCell>
                    )}
                    {staff && <TableCell>{r.score ?? '—'}</TableCell>}
                    <TableCell>
                      <Stack direction="row" spacing={1}>
                        <Button size="small" onClick={() => setSelected(r.id)} disabled={r.id === run?.id}>
                          Покажи
                        </Button>
                        {staff && r.status === 'SOLVING' && (
                          <Button size="small" color="warning" startIcon={<StopIcon />} onClick={() => void stop(r.id)}>
                            Спри
                          </Button>
                        )}
                      </Stack>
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
          <Stack spacing={2}>
            <Typography variant="h6" component="h2">
              {runName(run)}
            </Typography>
            {staff && run.publication && (
              <PublicationActions exam run={run} canPublish={staff} onChanged={() => void refresh()} />
            )}
            {run.status === 'FAILED' && <Alert severity="error">Генерирането не успя. Опитайте отново.</Alert>}
            {run.status === 'SOLVING' && (
              <Alert severity="info">Графикът се генерира; показан е най-добрият досега.</Alert>
            )}
            {staff && run.unassigned ? (
              <Alert severity="warning">Неразпределени изпити: {run.unassigned}</Alert>
            ) : null}
            {detailError && <Alert severity="error">{detailError}</Alert>}
            {staff && violations && (
              <>
                <Typography variant="subtitle1" component="h3">
                  Нарушени правила и неспазени желания
                </Typography>
                <ViolationsList violations={violations} />
              </>
            )}
            {run.status !== 'FAILED' && !exams && !detailError && <LinearProgress aria-label="Зареждане на изпитите" />}
            {exams && <ExamScheduleView exams={exams} />}
          </Stack>
        </Paper>
      )}
    </Stack>
  );
}
