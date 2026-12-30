import {
  Alert,
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, api, unwrap, type ExamMoveRequest, type ExamPlaces, type MoveResult } from '../api/client';
import { describeError, withRequestNumber } from '../lib/errors';
import { dateLabel, KIND_LABEL, type ScheduledExam } from '../lib/exams';
import { withReadableDates } from '../lib/format';
import { ActionError } from './ActionError';
import { CardProgress } from './CardProgress';
import { ChangeLine } from './ChangeLine';
import { brokenHard } from './LessonEditor';

/** Wait after the last chosen place before asking the server about it. */
const PREVIEW_DELAY = 250;

const CONFLICT = 'Междувременно друг потребител е променил или публикувал графика.';

interface Failure {
  text: string;
  /** The stored schedule is not the one on the screen (409): only reading it again helps. */
  conflict: boolean;
}

/** The reason of the server for a refused place (400) or a conflict (409), else a general sentence. */
function failureOf(what: string, e: unknown): Failure {
  const conflict = e instanceof ApiError && e.status === 409;
  const stated = conflict && !e.message.startsWith('HTTP ');
  const reason = stated ? withRequestNumber(withReadableDates(e.message), e) : describeError(e, { 409: CONFLICT });
  return { text: `${what} ${reason}`, conflict };
}

/** Why the server does not allow a place; an answer to the question, so without a request number. */
function refusalOf(e: unknown): string | undefined {
  if (!(e instanceof ApiError) || e.status !== 400) return undefined;
  return e.message.startsWith('HTTP ') ? describeError(e) : withReadableDates(e.message);
}

/** The offered values with the present one, which the server may leave out, in their order. */
function withPresent(offered: string[], present: string | undefined): string[] {
  return present && !offered.includes(present) ? [...offered, present].sort((a, b) => a.localeCompare(b)) : offered;
}

/** "Физика (СИТ 2 к. гр. 1)": tells the exams of one sitting apart. */
const withGroups = (exam: ScheduledExam) => `${exam.discipline} (${exam.groups.join(', ')})`;

function placeLabel(exam: ScheduledExam): string {
  const time = exam.date ? `${dateLabel(exam.date)}, ${exam.start ?? '—'} ч.` : 'без дата и час';
  return `${time}, ${exam.room ? `зала ${exam.room}` : 'без зала'}`;
}

interface Props {
  examScheduleId: string;
  /** The version of the schedule on the screen; a move of an older one is refused. */
  version: number;
  exam: ScheduledExam;
  onClose: () => void;
  onSaved: (result: MoveResult) => void;
  /** Reads the schedule and its version again after a conflict; rejects when it could not be read. */
  onReload: () => Promise<void>;
}

/**
 * Moves one exam of a solved draft to another date, start hour or room (F2, F8, F15): it shows which
 * rules change there before anything is saved. Use a `key` of the schedule and the exam.
 */
export function ExamMoveDialog({ examScheduleId, version, exam, onClose, onSaved, onReload }: Props) {
  /** What staff chose; a part that is missing stays as it is now. */
  const [chosen, setChosen] = useState<{ date?: string; start?: string; room?: string }>({});
  const [busy, setBusy] = useState<'save' | 'reload'>();
  const [actionFailure, setActionFailure] = useState<Failure>();
  /** Grows when the same questions have to be asked again. */
  const [attempt, setAttempt] = useState(0);

  const { id: examId } = exam;
  // Every answer is kept with its question, a new object for every change, and shown only for that one (#518).
  const placesQuestion = useMemo(
    () => ({ path: { examScheduleId }, examId, version, attempt }),
    [examScheduleId, examId, version, attempt],
  );
  const [placesAnswered, setPlacesAnswered] = useState<{
    question: typeof placesQuestion;
    places?: ExamPlaces;
    failure?: Failure;
  }>();
  useEffect(() => {
    let current = true;
    const { path, examId } = placesQuestion;
    api
      .GET('/api/exam-schedules/{examScheduleId}/places', { params: { path, query: { examId } } })
      .then((r) => current && setPlacesAnswered({ question: placesQuestion, places: unwrap(r) }))
      .catch(
        (e: unknown) =>
          current &&
          setPlacesAnswered({
            question: placesQuestion,
            failure: failureOf('Възможните места не могат да бъдат заредени.', e),
          }),
      );
    return () => {
      current = false;
    };
  }, [placesQuestion]);
  const placesAnswer = placesAnswered?.question === placesQuestion ? placesAnswered : undefined;
  const places = placesAnswer?.places;

  const date = chosen.date ?? exam.date ?? '';
  const start = chosen.start ?? exam.start ?? '';
  const room = chosen.room ?? exam.room ?? '';
  const newTime = date !== (exam.date ?? '') || start !== (exam.start ?? '');
  const newRoom = room !== (exam.room ?? '');

  const startsOn = (day: string) =>
    withPresent(places?.times.find((t) => t.date === day)?.starts ?? [], day === exam.date ? exam.start : undefined);
  const dates = withPresent(places?.times.map((t) => t.date) ?? [], exam.date);
  const starts = startsOn(date);
  const offeredRooms = places?.rooms.map((r) => ({ id: r.id, label: `${r.id} — ${r.capacity} места` })) ?? [];
  const rooms =
    exam.room && !offeredRooms.some((r) => r.id === exam.room)
      ? [{ id: exam.room, label: exam.room }, ...offeredRooms]
      : offeredRooms;

  const question = useMemo(() => {
    if (!newTime && !newRoom) return undefined;
    const body: Omit<ExamMoveRequest, 'preview'> = {
      examId,
      ...(newTime ? { date, start } : {}),
      ...(newRoom ? { roomId: room } : {}),
      version,
    };
    return { path: { examScheduleId }, body, attempt };
  }, [examScheduleId, examId, newTime, date, start, newRoom, room, version, attempt]);
  const [answered, setAnswered] = useState<{
    question: typeof question;
    preview?: MoveResult;
    refused?: string;
    failure?: Failure;
  }>();
  useEffect(() => {
    if (!question) return;
    let current = true;
    const timer = setTimeout(() => {
      api
        .POST('/api/exam-schedules/{examScheduleId}/moves', {
          params: { path: question.path },
          body: { ...question.body, preview: true },
        })
        .then((r) => current && setAnswered({ question, preview: unwrap(r) }))
        .catch((e: unknown) => {
          if (!current) return;
          const refused = refusalOf(e);
          setAnswered(
            refused ? { question, refused } : { question, failure: failureOf('Правилата не могат да бъдат проверени.', e) },
          );
        });
    }, PREVIEW_DELAY);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [question]);
  const answer = question && answered?.question === question ? answered : undefined;
  const preview = answer?.preview;

  /** The question whose broken hard rules were accepted, so another place clears the tick. */
  const [accepted, setAccepted] = useState<typeof question>();
  const hard = brokenHard(preview);
  const confirmed = hard.length === 0 || (!!question && accepted === question);

  const failure = actionFailure ?? placesAnswer?.failure ?? answer?.failure;

  const choose = (part: typeof chosen) => {
    setActionFailure(undefined);
    setChosen((c) => ({ ...c, ...part }));
  };
  const chooseDate = (day: string) => {
    const hours = startsOn(day);
    // The hour stays when the new day has it.
    choose({ date: day, start: hours.includes(start) ? start : (hours[0] ?? '') });
  };

  const save = async () => {
    if (!question) return;
    setActionFailure(undefined);
    setBusy('save');
    try {
      const result = unwrap(
        await api.POST('/api/exam-schedules/{examScheduleId}/moves', {
          params: { path: question.path },
          body: { ...question.body, preview: false },
        }),
      );
      onSaved(result);
    } catch (e) {
      const refused = refusalOf(e);
      setActionFailure(
        refused
          ? { text: `Изпитът не е преместен. ${refused}`, conflict: false }
          : failureOf('Изпитът не е преместен.', e),
      );
    }
    setBusy(undefined);
  };

  const reload = async () => {
    setBusy('reload');
    try {
      await onReload();
      setChosen({});
      setActionFailure(undefined);
      setAttempt((n) => n + 1);
    } catch (e) {
      // The conflict stays, since the old schedule is still on the screen.
      setActionFailure({ ...failureOf('Графикът не може да бъде зареден отново.', e), conflict: true });
    }
    setBusy(undefined);
  };

  const spinner = <CircularProgress size={16} color="inherit" aria-label="Изпълнява се" />;
  const failureAction = failure?.conflict ? (
    <Button
      color="inherit"
      size="small"
      disabled={!!busy}
      startIcon={busy === 'reload' ? spinner : undefined}
      onClick={() => void reload()}
    >
      Зареди отново
    </Button>
  ) : actionFailure ? undefined : (
    <Button color="inherit" size="small" onClick={() => setAttempt((n) => n + 1)}>
      Опитай отново
    </Button>
  );

  const timeRefusal = places?.timeRefusal && withReadableDates(places.timeRefusal);
  const roomRefusal = places?.roomRefusal && withReadableDates(places.roomRefusal);
  const locked = !places || !!busy;
  // Long names wrap instead of being cut off on a phone (D10.1).
  const wrap = {
    '& .MuiSelect-select.MuiSelect-select': { whiteSpace: 'normal' },
    // The reason why a select is locked is read, so it is not as pale as the select.
    '& .MuiFormHelperText-root.Mui-disabled': { color: 'text.secondary' },
  };

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={() => !busy && onClose()} aria-labelledby="exam-move-title">
      {!placesAnswer && <CardProgress label="Зареждане на възможните места" />}
      <DialogTitle id="exam-move-title">Преместване на изпит</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Stack spacing={0.5}>
            <Typography sx={{ fontWeight: 'bold' }}>
              {exam.discipline} ({KIND_LABEL[exam.kind]})
            </Typography>
            <Typography variant="body2">Групи: {exam.groups.join(', ')}</Typography>
            <Typography variant="body2">Изпитващи: {exam.examiners.join(', ')}</Typography>
            <Typography variant="body2">Сега: {placeLabel(exam)}</Typography>
          </Stack>
          <TextField
            select
            label="Нова дата"
            value={date}
            disabled={locked || !!timeRefusal}
            helperText={timeRefusal}
            onChange={(e) => chooseDate(e.target.value)}
            sx={wrap}
          >
            {dates.map((day) => (
              <MenuItem key={day} value={day}>
                {dateLabel(day)}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Нов начален час"
            value={start}
            disabled={locked || !!timeRefusal || !date}
            onChange={(e) => choose({ date, start: e.target.value })}
          >
            {starts.map((hour) => (
              <MenuItem key={hour} value={hour}>
                {hour}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Нова зала"
            value={room}
            disabled={locked || !!roomRefusal}
            helperText={roomRefusal}
            onChange={(e) => choose({ room: e.target.value })}
            sx={wrap}
          >
            {rooms.map((r) => (
              <MenuItem key={r.id} value={r.id}>
                {r.label}
              </MenuItem>
            ))}
          </TextField>
          {places && !timeRefusal && places.movedTogether.length > 0 && (
            <Alert severity="info">
              При нова дата или час се местят и изпитите, които се провеждат заедно с този:{' '}
              {places.movedTogether.map(withGroups).join('; ')}.
            </Alert>
          )}
          {failure && !actionFailure && (
            <Alert severity="error" action={failureAction}>
              {failure.text}
            </Alert>
          )}
          {answer?.refused && <Alert severity="error">Това място не е допустимо: {answer.refused}</Alert>}
          {question && !answer && <Typography variant="body2">Проверка на правилата…</Typography>}
          {preview && (
            <Stack spacing={1} role="group" aria-label="Правила при преместването">
              <Typography variant="body2">
                Оценка: {preview.scoreBefore} → {preview.score}
              </Typography>
              {preview.changes.length === 0 && <Alert severity="info">Никое правило не се променя.</Alert>}
              {preview.changes.map((c) => (
                <ChangeLine key={`${c.rule}-${c.constraint}`} change={c} />
              ))}
              {hard.length > 0 && (
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={confirmed}
                      disabled={!!busy}
                      onChange={(e) => setAccepted(e.target.checked ? question : undefined)}
                    />
                  }
                  label="Разбирам, че твърдо правило се нарушава повече, и искам да запазя преместването"
                />
              )}
            </Stack>
          )}
          {/* Next to the buttons: the rules above can be many screens long (D8.1). */}
          {actionFailure && <ActionError action={failureAction}>{actionFailure.text}</ActionError>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button disabled={!!busy} onClick={onClose}>
          Отказ
        </Button>
        <Button
          variant="contained"
          disabled={!preview || !confirmed || !!busy || !!failure?.conflict}
          startIcon={busy === 'save' ? spinner : undefined}
          onClick={() => void save()}
        >
          Запази преместването
        </Button>
      </DialogActions>
    </Dialog>
  );
}
