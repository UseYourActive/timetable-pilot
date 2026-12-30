import {
  Alert,
  Autocomplete,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
  List,
  ListItem,
  ListItemText,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  unwrap,
  type FilterOptions,
  type LessonCancellation,
  type Sheet,
  type TimeGrid,
  type Term,
} from '../api/client';
import { describeRefusal } from '../lib/errors';
import { formatDate, parseDate } from '../lib/format';
import { weeklyClassesOn, type TeacherClass } from '../lib/teacherWeek';
import { cancelledText, holidayOn, teachingWeek, weekDates, weekOf, type TeachingWeek } from '../lib/teachingWeek';
import { ActionError } from './ActionError';
import { classTime } from './DayView';

type Teacher = FilterOptions['teachers'][number];

interface FormProps {
  /** The published timetable. */
  timetableId: string;
  grid: TimeGrid;
  /** What is marked already. */
  records: LessonCancellation[];
  onMarked: (record: LessonCancellation) => void;
  /** Whether a class is being marked; the dialog stays open until the server has answered. */
  busy: boolean;
  onBusy: (busy: boolean) => void;
}

interface Props extends Omit<FormProps, 'busy' | 'onBusy'> {
  open: boolean;
  onClose: () => void;
}

/** The teaching week of a date, or the sentence why no class is held on it. */
function dayOf(term: Term, date: string): { week: TeachingWeek } | { closed: string } {
  const holiday = holidayOn(term.nonTeachingDays, date);
  if (holiday !== undefined) return { closed: `Неучебен ден: ${holiday}. На ${formatDate(date)} няма занятия.` };
  const number = weekOf(term.termStartDate, date);
  if (number < 1 || number > term.teachingWeeks) {
    const last = weekDates(term.termStartDate, term.teachingWeeks).SUNDAY;
    return {
      closed: `${formatDate(date)} е извън семестъра (${formatDate(term.termStartDate)} – ${formatDate(last)}). Изберете друга дата.`,
    };
  }
  return { week: teachingWeek(term, number) };
}

/** The classes of the teacher on the date, each with its button. */
function Classes({
  classes,
  week,
  date,
  grid,
  records,
  marking,
  marked,
  onMark,
}: {
  classes: TeacherClass[];
  week: TeachingWeek;
  date: string;
  grid: TimeGrid;
  records: LessonCancellation[];
  /** The class whose request runs. */
  marking?: string;
  /** The class marked last: its button is gone, so its text takes the focus. */
  marked?: string;
  onMark: (lessonId: string) => void;
}) {
  const status = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (marked) status.current?.focus();
  }, [marked]);
  return (
    <List dense disablePadding aria-label={`Занятия на ${formatDate(date)}`}>
      {classes.map(({ entry, groups }) => {
        const recorded = records.some((r) => r.applies && r.lessonId === entry.lessonId && r.date === date);
        const text = cancelledText(recorded ? { ...entry, cancelledDates: [date] } : entry, week);
        const time = classTime(entry, grid.hours);
        return (
          <ListItem key={entry.lessonId} disableGutters divider sx={{ gap: 2, flexWrap: 'wrap' }}>
            <ListItemText
              primary={`${time} · ${entry.typeLabel} ${entry.subject}`}
              secondary={[entry.room && `зала ${entry.room}`, groups.join('; ')].filter(Boolean).join(' · ')}
              sx={{ overflowWrap: 'anywhere', flex: '1 1 160px' }}
            />
            {text === undefined ? (
              <Button
                variant="outlined"
                aria-label={`Отпада: ${entry.typeLabel} ${entry.subject}, ${time}`}
                disabled={marking !== undefined}
                onClick={() => onMark(entry.lessonId)}
                startIcon={
                  marking === entry.lessonId ? (
                    <CircularProgress size={16} color="inherit" aria-label="Отбелязване" />
                  ) : undefined
                }
              >
                Отпада
              </Button>
            ) : (
              <Typography
                component="span"
                variant="body2"
                color="error"
                sx={{ fontWeight: 700 }}
                ref={marked === entry.lessonId ? status : undefined}
                tabIndex={-1}
              >
                {text}
              </Typography>
            )}
          </ListItem>
        );
      })}
    </List>
  );
}

/** The content of the dialog. It lives only while the dialog is open, so it always starts with the present data. */
function CancelClassForm({ timetableId, grid, records, onMarked, busy, onBusy }: FormProps) {
  const [attempt, setAttempt] = useState(0);
  const [base, setBase] = useState<{ attempt: number; term?: Term; teachers?: Teacher[]; error?: string }>();
  const [typed, setTyped] = useState('');
  const [teacher, setTeacher] = useState<Teacher | null>(null);
  // Kept with the teacher and the attempt it answers, so it is never shown for another one.
  const [answer, setAnswer] = useState<{ teacherId: string; attempt: number; sheets?: Sheet[]; error?: string }>();
  const [marking, setMarking] = useState<string>();
  const [marked, setMarked] = useState<string>();
  const [error, setError] = useState<string>();
  const teacherId = teacher?.id;

  useEffect(() => {
    let current = true;
    void Promise.all([
      api.GET('/api/term'),
      api.GET('/api/timetables/{timetableId}/filters', { params: { path: { timetableId } } }),
    ])
      .then(([term, filters]) => {
        const loaded = { attempt, term: unwrap(term), teachers: unwrap(filters).teachers };
        if (current) setBase(loaded);
      })
      .catch((e: unknown) => current && setBase({ attempt, error: describeRefusal(e) }));
    return () => {
      current = false;
    };
  }, [timetableId, attempt]);

  useEffect(() => {
    if (!teacherId) return;
    let current = true;
    api
      .GET('/api/timetables/{timetableId}/sheets', { params: { path: { timetableId }, query: { teacher: teacherId } } })
      .then((r) => {
        const sheets = unwrap(r);
        if (current) setAnswer({ teacherId, attempt, sheets });
      })
      .catch((e: unknown) => current && setAnswer({ teacherId, attempt, error: describeRefusal(e) }));
    return () => {
      current = false;
    };
  }, [timetableId, teacherId, attempt]);

  const loaded = base?.attempt === attempt ? base : undefined;
  const found = answer?.teacherId === teacherId && answer?.attempt === attempt ? answer : undefined;
  const date = parseDate(typed.trim());
  const wrongDate = typed.trim() !== '' && date === undefined;
  const term = loaded?.term;
  const day = useMemo(() => (term && date ? dayOf(term, date) : undefined), [term, date]);
  const week = day && 'week' in day ? day.week : undefined;
  const sheets = found?.sheets;
  const classes = useMemo(
    () => (sheets && week && date ? weeklyClassesOn(sheets, week, date) : undefined),
    [sheets, week, date],
  );
  const loadError = loaded?.error ?? found?.error;
  const loading = !loaded || (teacherId !== undefined && !found);

  /** Another date or teacher: what was said about the former classes is over. */
  function forget() {
    setError(undefined);
    setMarked(undefined);
  }

  async function mark(lessonId: string) {
    if (!date) return;
    setMarking(lessonId);
    onBusy(true);
    forget();
    try {
      const record = unwrap(
        await api.POST('/api/timetables/{timetableId}/lesson-cancellations', {
          params: { path: { timetableId } },
          body: { lessonId, date },
        }),
      );
      onMarked(record);
      setMarked(lessonId);
    } catch (e) {
      setError(describeRefusal(e));
    } finally {
      setMarking(undefined);
      onBusy(false);
    }
  }

  return (
    <Stack spacing={2} sx={{ pt: 1 }}>
      <TextField
        label="Дата"
        value={typed}
        disabled={busy}
        error={wrongDate}
        helperText={
          wrongDate ? 'Датата не е разпозната. Въведете я като 25.11.2026.' : 'Във вида ДД.ММ.ГГГГ, например 25.11.2026'
        }
        onChange={(e) => {
          setTyped(e.target.value);
          forget();
        }}
      />
      <Autocomplete
        options={loaded?.teachers ?? []}
        getOptionLabel={(t) => t.name}
        getOptionKey={(t) => t.id}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        noOptionsText="Няма преподаватели"
        disabled={busy}
        value={teacher}
        onChange={(_, t) => {
          setTeacher(t);
          forget();
        }}
        renderInput={(params) => <TextField {...params} label="Преподавател" />}
      />
      {/* Its place is kept, so nothing below moves when the bar goes (D9.2). */}
      <Box sx={{ height: 4 }}>{loading && !loadError && <LinearProgress aria-label="Зареждане на занятията" />}</Box>
      {loadError && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" onClick={() => setAttempt((n) => n + 1)}>
              Опитай отново
            </Button>
          }
        >
          Занятията не могат да бъдат заредени. {loadError}
        </Alert>
      )}
      {day && 'closed' in day && <Alert severity="info">{day.closed}</Alert>}
      {week && !teacher && !loadError && <Alert severity="info">Изберете преподавател, за да видите занятията.</Alert>}
      {classes?.length === 0 && date && teacher && (
        <Alert severity="info">
          На {formatDate(date)} {teacher.name} няма седмични занятия. Изберете друга дата или друг преподавател.
        </Alert>
      )}
      {classes && classes.length > 0 && week && date && (
        <Classes
          classes={classes}
          week={week}
          date={date}
          grid={grid}
          records={records}
          marking={marking}
          marked={marked}
          onMark={(lessonId) => void mark(lessonId)}
        />
      )}
      {/* After all classes of the day, so it scrolls into view: on a phone the pressed button can be a screen above (D8.1). */}
      {error && <ActionError>Занятието не е отбелязано. {error}</ActionError>}
    </Stack>
  );
}

/** Staff choose a date and a teacher and mark a class of that day as not held (F2, #889). */
export function CancelClassDialog({ open, onClose, ...form }: Props) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onClose={() => !busy && onClose()}
      fullWidth
      maxWidth="sm"
      aria-labelledby="cancel-class-title"
    >
      <DialogTitle id="cancel-class-title">Отбележи отпаднало занятие</DialogTitle>
      <DialogContent>
        <CancelClassForm {...form} busy={busy} onBusy={setBusy} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Затвори
        </Button>
      </DialogActions>
    </Dialog>
  );
}
