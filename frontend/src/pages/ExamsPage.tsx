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
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, exportExamHtml, unwrap, type ConstraintViolation, type ExamWeeklyCheck, type IgnoredWish, type MoveResult, type Schemas } from '../api/client';
import { ActionError } from '../components/ActionError';
import { CardProgress } from '../components/CardProgress';
import { ExamMoveDialog } from '../components/ExamMoveDialog';
import { ExamScheduleView } from '../components/ExamScheduleView';
import { ExamSessionForm } from '../components/ExamSessionForm';
import { IgnoredWishes } from '../components/IgnoredWishes';
import { PublicationActions } from '../components/PublicationActions';
import { SecondsField } from '../components/SecondsField';
import { StartFromField } from '../components/StartFromField';
import { useShowMore } from '../components/ShowMore';
import { ViolationsList } from '../components/ViolationsList';
import { WeeklyCheck } from '../components/WeeklyCheck';
import { describeDetail, describeError, describeRefusal, keepNumber } from '../lib/errors';
import {
  examStatusLabel,
  FORM_LABEL,
  KIND_LABEL,
  publishedLabel,
  sessionLabel,
  shortDate,
  startSchedules,
  type ExamScheduleStatus,
  type ScheduledExam,
} from '../lib/exams';
import { progress, publicationLabel, runLabel } from '../lib/format';
import { useRunDetail } from '../lib/runDetail';

type Session = Schemas['ExamSessionSummary'];

/** The answers about the shown run; an error stands next to the last good answer. */
interface Detail {
  exams: ScheduledExam[];
  examsError: string;
  violations: ConstraintViolation[];
  violationsError: string;
  wishes: IgnoredWish[];
  wishesError: string;
  weeklyCheck: ExamWeeklyCheck;
  weeklyCheckError: string;
}

interface Props {
  /** Staff and admin enter, generate and publish sessions; visitors read published schedules. */
  staff: boolean;
}

/** "Готов, с нарушения, чернова": how the run ended and its publication. */
function staffState(run: ExamScheduleStatus): string {
  const publication = publicationLabel(run);
  return publication ? `${examStatusLabel(run)}, ${publication.toLowerCase()}` : examStatusLabel(run);
}

const MOVED_ID = 'exam-moved';
const moveButtonId = (examId: string) => `move-exam-${examId}`;

/** Exam sessions (F8, F9): settings, generation, the schedule by date, broken rules, publication. */
export function ExamsPage({ staff }: Props) {
  const [sessions, setSessions] = useState<Session[]>();
  const [runs, setRuns] = useState<ExamScheduleStatus[]>();
  const [loadError, setLoadError] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const [sessionId, setSessionId] = useState('');
  const [seconds, setSeconds] = useState<number | undefined>(60);
  const [startError, setStartError] = useState<string>();
  const [stopError, setStopError] = useState<string>();
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState<string>();
  const { visible, more } = useShowMore(runs?.length ?? 0);
  const [, setTick] = useState(0);
  /** The exam whose dialog is open, and the last saved move, each with its run. */
  const [moving, setMoving] = useState<{ runId: string; examId: string }>();
  const [moved, setMoved] = useState<{ runId: string; text: string }>();
  /** Grows when the details of the same version have to be read again. */
  const [reads, setReads] = useState(0);
  /** The saved exam whose button takes the focus back once its row has moved to the new date. */
  const refocus = useRef<string>(undefined);

  // Sets state only in `then` and `catch`, so an effect may call it (rule set-state-in-effect).
  const refresh = useCallback(
    () =>
      api
        .GET('/api/exam-schedules', { params: { query: { includeCancelled: staff } } })
        .then((r) => {
          setRuns(unwrap(r));
          return staff ? api.GET('/api/exam-sessions').then((s) => setSessions(unwrap(s))) : undefined;
        })
        .then(() => setLoadError(undefined))
        .catch((e: unknown) => setLoadError((shown) => keepNumber(shown, describeError(e)))),
    [staff],
  );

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
  // Grows with every exam moved by hand, also when the score stays the same.
  const runVersion = run?.version;
  const failed = runStatus === 'FAILED';
  const [
    { exams, examsError, violations, violationsError, wishes, wishesError, weeklyCheck, weeklyCheckError },
    keep,
  ] = useRunDetail<Detail>(failed ? undefined : runId);
  const chosenSession = sessionId || sessions?.[0]?.id || '';
  /** The schedule the new run starts from, with the session it was chosen for; undefined starts from nothing. */
  const [startFrom, setStartFrom] = useState<{ examScheduleId: string; sessionId: string }>();
  const startOptions = staff ? startSchedules(runs ?? [], chosenSession) : [];
  // Another session, or a list without the chosen schedule: back to „Празен график“, also when it is offered again later.
  if (
    startFrom &&
    (startFrom.sessionId !== chosenSession || !startOptions.some((o) => o.id === startFrom.examScheduleId))
  ) {
    setStartFrom(undefined);
  }

  useEffect(() => {
    if (!runId || runStatus === 'FAILED') return;
    let current = true;
    const path = { examScheduleId: runId };
    api
      .GET('/api/exam-schedules/{examScheduleId}/exams', { params: { path } })
      .then((r) => current && keep(runId, { exams: unwrap(r), examsError: undefined }))
      .catch(
        (e: unknown) =>
          current && keep(runId, { examsError: `Изпитите не могат да бъдат заредени. ${describeError(e)}` }),
      );
    if (staff) {
      api
        .GET('/api/exam-schedules/{examScheduleId}/violations', { params: { path } })
        .then((r) => current && keep(runId, { violations: unwrap(r), violationsError: undefined }))
        .catch(
          (e: unknown) =>
            current &&
            keep(runId, { violationsError: `Нарушените правила не могат да бъдат заредени. ${describeError(e)}` }),
        );
    }
    return () => {
      current = false;
    };
  }, [runId, runStatus, runScore, runVersion, reads, staff, keep]);

  // Apart from the details above and without the score (a move by hand changes the version): the answer can take 10 seconds and only a solved run has one.
  useEffect(() => {
    if (!staff || !runId || runStatus !== 'SOLVED') return;
    let current = true;
    api
      .GET('/api/exam-schedules/{examScheduleId}/ignored-wishes', { params: { path: { examScheduleId: runId } } })
      .then((r) => current && keep(runId, { wishes: unwrap(r), wishesError: undefined }))
      .catch(
        (e: unknown) =>
          current && keep(runId, { wishesError: `Неспазените желания не могат да бъдат заредени. ${describeDetail(e)}` }),
      );
    return () => {
      current = false;
    };
  }, [runId, runStatus, runVersion, reads, staff, keep]);

  // Once per run: the answer is fixed when the run starts, so neither a new score nor the end of the run changes it.
  useEffect(() => {
    if (!staff || !runId || failed) return;
    let current = true;
    api
      .GET('/api/exam-schedules/{examScheduleId}/weekly-check', { params: { path: { examScheduleId: runId } } })
      .then((r) => current && keep(runId, { weeklyCheck: unwrap(r), weeklyCheckError: undefined }))
      .catch(
        (e: unknown) =>
          current &&
          keep(runId, {
            weeklyCheckError: `Сравнението със седмичния разпис не може да бъде заредено. ${describeError(e)}`,
          }),
      );
    return () => {
      current = false;
    };
  }, [runId, failed, staff, keep]);

  useEffect(() => {
    const examId = refocus.current;
    refocus.current = undefined;
    // Only when the row was drawn anew and the focus went with it, never away from what staff do meanwhile.
    if (!examId || document.activeElement !== document.body) return;
    // The list shows 50 exams at a time: when the new date is further down, the message takes the focus.
    (document.getElementById(moveButtonId(examId)) ?? document.getElementById(MOVED_ID))?.focus();
  }, [exams]);

  async function start() {
    if (starting || !chosenSession || seconds === undefined) return;
    setStartError(undefined);
    setStarting(true);
    try {
      const started = unwrap(
        await api.POST('/api/exam-schedules', {
          body: {
            sessionId: chosenSession,
            timeLimitSeconds: seconds,
            ...(startFrom && { fromExamScheduleId: startFrom.examScheduleId }),
          },
        }),
      );
      setSelected(started.id);
      await refresh();
    } catch (e) {
      setStartError(
        `Изпитният график не беше стартиран. ${describeRefusal(e, { 404: 'Сесията не е намерена. Обновете страницата.' })}`,
      );
    } finally {
      setStarting(false);
    }
  }

  async function stop(id: string) {
    setStopError(undefined);
    setStopping(id);
    try {
      unwrap(await api.POST('/api/exam-schedules/{examScheduleId}/stop', { params: { path: { examScheduleId: id } } }));
    } catch (e) {
      setStopError(`Изпитният график не беше спрян. ${describeError(e)}`);
    }
    await refresh();
    setStopping(undefined);
  }

  function onMoved(id: string, exam: ScheduledExam, result: MoveResult) {
    const { version, score, hardScore, softScore, feasible } = result;
    refocus.current = exam.id;
    setMoving(undefined);
    setMoved({ runId: id, text: `Изпитът „${exam.discipline}“ е преместен. Оценка: ${score}.` });
    // At once, so the details are read again and the next move fits also when the list cannot be read.
    setRuns((all) => all?.map((r) => (r.id === id ? { ...r, version, score, hardScore, softScore, feasible } : r)));
    void refresh();
  }

  /** After a conflict: the run with its version, then its details. */
  async function reload(id: string) {
    const read = unwrap(await api.GET('/api/exam-schedules/{examScheduleId}', { params: { path: { examScheduleId: id } } }));
    setRuns((all) => all?.map((r) => (r.id === id ? read : r)));
    setReads((n) => n + 1);
  }

  const editable = staff && run?.status === 'SOLVED' && run.publication === 'DRAFT';
  const movingExam =
    editable && moving?.runId === run.id ? exams?.find((e) => e.id === moving.examId) : undefined;

  const runName = (r: ExamScheduleStatus) => (staff ? r.sessionName : sessionLabel(r));

  // The sessions come after the schedules: either call can be the one that failed.
  const sessionsFailed = staff && !sessions && loadError;
  const retry = (
    <Button
      color="inherit"
      onClick={() => {
        setLoadError(undefined);
        void refresh();
      }}
    >
      Опитай отново
    </Button>
  );

  return (
    <Stack spacing={3}>
      {staff && (
        <Paper sx={{ p: 2, position: 'relative' }}>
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
        <Paper sx={{ p: 2, position: 'relative' }}>
          {!sessions && !loadError && <CardProgress label="Зареждане на изпитните сесии" />}
          <Typography variant="h6" component="h2" gutterBottom>
            Генериране на изпитен график
          </Typography>
          {sessionsFailed ? (
            <Alert severity="error" action={retry}>
              Изпитните сесии не могат да бъдат заредени. {loadError}
            </Alert>
          ) : sessions?.length === 0 ? (
            <Alert severity="info">Първо импортирайте или съставете изпитна сесия.</Alert>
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
              sx={{ alignItems: { md: 'flex-start' } }}
            >
              <TextField
                select
                size="small"
                label="Сесия"
                value={chosenSession}
                disabled={!sessions}
                onChange={(e) => setSessionId(e.target.value)}
                // The names are longer than a phone is wide: they wrap instead of being cut off.
                sx={{ width: { md: 440 }, '& .MuiSelect-select.MuiSelect-select': { whiteSpace: 'normal' } }}
              >
                {(sessions ?? []).map((s) => (
                  <MenuItem key={s.id} value={s.id} sx={{ whiteSpace: 'normal' }}>
                    {s.name} (
                    {s.name !== sessionLabel(s) &&
                      `${KIND_LABEL[s.kind]}, ${FORM_LABEL[s.studyForm]}, ${shortDate(s.firstDay)}–${shortDate(s.lastDay)}, `}
                    {s.exams} изпита)
                  </MenuItem>
                ))}
              </TextField>
              <StartFromField
                size="small"
                emptyLabel="Празен график"
                options={startOptions.map((o) => ({ id: o.id, label: runLabel(o) }))}
                value={startFrom?.examScheduleId}
                disabled={!sessions}
                onChange={(examScheduleId) =>
                  setStartFrom(examScheduleId ? { examScheduleId, sessionId: chosenSession } : undefined)
                }
              />
              <SecondsField value={seconds} onChange={setSeconds} disabled={!sessions} />
              <Button
                type="submit"
                variant="contained"
                disabled={!sessions || starting || seconds === undefined}
                startIcon={starting ? <CircularProgress size={16} color="inherit" aria-label="Стартиране" /> : <PlayArrowIcon />}
                // The two selects give way on a narrow screen, not the button.
                sx={{ flexShrink: 0 }}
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

      <Paper sx={{ p: 2, position: 'relative' }}>
        {!runs && !loadError && <CardProgress label="Зареждане на изпитните графици" />}
        <Typography variant="h6" component="h2" gutterBottom>
          Изпитни графици
        </Typography>
        {loadError && !(runs && sessionsFailed) && (
          <Alert severity="error" action={retry}>
            Изпитните графици не могат да бъдат заредени. {loadError}
          </Alert>
        )}
        {runs?.length === 0 && (
          <Alert severity="info">
            {staff ? 'Още няма изпитни графици. Импортирайте или съставете сесия и я генерирайте.' : 'Още няма публикувани изпитни графици. Проверете отново по-късно.'}
          </Alert>
        )}
        {runs && runs.length > 0 && (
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
                {runs.slice(0, visible).map((r) => (
                  <TableRow key={r.id} selected={r.id === run?.id}>
                    <TableCell>
                      {runName(r)}
                      {runName(r) !== sessionLabel(r) && (
                        <Typography variant="body2" color="text.secondary">
                          {sessionLabel(r)}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell>{staff ? staffState(r) : publishedLabel(r)}</TableCell>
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
                          <Button
                            size="small"
                            color="warning"
                            disabled={stopping === r.id}
                            startIcon={stopping === r.id ? <CircularProgress size={16} color="inherit" aria-label="Спиране" /> : <StopIcon />}
                            onClick={() => void stop(r.id)}
                          >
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
        )}
        {more}
        {stopError && <ActionError>{stopError}</ActionError>}
      </Paper>

      {run && (
        <Paper sx={{ p: 2, position: 'relative' }}>
          {run.status !== 'FAILED' && !exams && !examsError && <CardProgress label="Зареждане на изпитите" />}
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
            {staff && run.status === 'SOLVED' && typeof run.moved === 'number' && (
              <div>
                <Typography>
                  Преместени изпити: {run.moved} от {run.exams}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Преместен е изпит с друга дата, час или зала.
                </Typography>
              </div>
            )}
            {staff && violationsError && <Alert severity="error">{violationsError}</Alert>}
            {staff && violations && (
              <>
                <Typography variant="subtitle1" component="h3">
                  Нарушени правила
                </Typography>
                <ViolationsList violations={violations} />
              </>
            )}
            {examsError && <Alert severity="error">{examsError}</Alert>}
            {exams && (
              <ExamScheduleView
                // Another schedule starts without the filters and the export error of the one before.
                key={run.id}
                exams={exams}
                loadExport={(filters) => exportExamHtml(run.id, filters)}
                action={
                  editable
                    ? (exam) => (
                        <Button
                          id={moveButtonId(exam.id)}
                          size="small"
                          aria-label={`Премести „${exam.discipline}“, ${exam.groups.join(', ')}`}
                          onClick={() => {
                            // Chosen, so a run that somebody starts meanwhile does not take its place.
                            setSelected(run.id);
                            setMoved(undefined);
                            setMoving({ runId: run.id, examId: exam.id });
                          }}
                        >
                          Премести
                        </Button>
                      )
                    : undefined
                }
              />
            )}
            {moved?.runId === run.id && (
              // The list can be many screens long: the message stays at the lower edge of the window.
              <Alert id={MOVED_ID} tabIndex={-1} severity="success" onClose={() => setMoved(undefined)} sx={{ position: 'sticky', bottom: 8, zIndex: 1 }}>
                {moved.text}
              </Alert>
            )}
            {movingExam && (
              <ExamMoveDialog
                key={`${run.id}/${movingExam.id}`}
                examScheduleId={run.id}
                version={run.version ?? 0}
                exam={movingExam}
                onClose={() => setMoving(undefined)}
                onSaved={(result) => onMoved(run.id, movingExam, result)}
                onReload={() => reload(run.id)}
              />
            )}
            {/* Below the exams, and only once they are there: a late answer must not move what staff read (D9.2). */}
            {staff && !failed && (exams || examsError) && (
              <WeeklyCheck key={`weekly-${run.id}`} check={weeklyCheck} error={weeklyCheckError} />
            )}
            {staff && run.status === 'SOLVED' && (exams || examsError) && (
              <IgnoredWishes key={`wishes-${run.id}`} wishes={wishes} error={wishesError} />
            )}
          </Stack>
        </Paper>
      )}
    </Stack>
  );
}
