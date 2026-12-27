import PushPinIcon from '@mui/icons-material/PushPin';
import UndoIcon from '@mui/icons-material/Undo';
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  LinearProgress,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, unwrap, type Schemas, type SheetEntry, type TimeGrid, type TimetableStatus } from '../api/client';
import { describeError } from '../lib/errors';
import type { MoveTarget, SheetEditing } from './SheetView';
import { ViolationsList } from './ViolationsList';

export type MoveResult = Schemas['MoveResult'];
type RuleChange = Schemas['RuleChange'];

/** A saved move, kept so it can be undone by the opposite move. */
interface SavedMove {
  lessonId: string;
  subject: string;
  day: string;
  startHour: number;
}

/** Wait after the last place a class was held over before asking for a preview. */
const PREVIEW_DELAY = 250;

/** The worse hard rules of a preview: a save needs a confirmation then. */
export function brokenHard(result: MoveResult | undefined): RuleChange[] {
  return result?.changes.filter((c) => c.hard && c.worse) ?? [];
}

/**
 * State of moving classes by hand in one timetable (F2, F15): the held class, the place it is
 * held over, the preview of that place, saving, undo, pins and solving again.
 */
export function useLessonEditor({
  run,
  grid,
  enabled,
  onSaved,
  onSolving,
}: {
  run?: TimetableStatus;
  grid: TimeGrid;
  enabled: boolean;
  /** Something was saved: the sheets and the run must be read again. */
  onSaved: () => void;
  /** A new run started from this one. */
  onSolving: (run: TimetableStatus) => void;
}) {
  const runId = run?.id;
  const [selected, setSelected] = useState<SheetEntry>();
  const [target, setTarget] = useState<{ day: string; startHour: number }>();
  const [preview, setPreview] = useState<MoveResult>();
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [version, setVersion] = useState(run?.version);
  const [history, setHistory] = useState<SavedMove[]>([]);

  useEffect(() => setVersion(run?.version), [runId, run?.version]);
  useEffect(() => {
    setSelected(undefined);
    setTarget(undefined);
    setHistory([]);
    setMessage(undefined);
    setError(undefined);
  }, [runId]);

  // The preview of the place the class is held over, asked once the class rests there.
  useEffect(() => {
    setPreview(undefined);
    if (!runId || !selected || !target || version === undefined) return;
    let current = true;
    setChecking(true);
    setError(undefined);
    const timer = setTimeout(() => {
      api
        .POST('/api/timetables/{timetableId}/moves', {
          params: { path: { timetableId: runId } },
          body: { lessonId: selected.lessonId, day: target.day, startHour: target.startHour, version, preview: true },
        })
        .then((r) => current && setPreview(unwrap(r)))
        .catch((e: unknown) => current && setError(describeError(e)))
        .finally(() => current && setChecking(false));
    }, PREVIEW_DELAY);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [runId, selected, target, version]);

  const cancel = useCallback(() => {
    setSelected(undefined);
    setTarget(undefined);
  }, []);

  // The grid comes from the server; until it arrives it may lack its hours and days.
  const hourCount = grid.hours?.length ?? 0;
  const dayOrder = useMemo(() => grid.days?.map((d) => d.day) ?? [], [grid.days]);
  const moveTo = useCallback((entry: SheetEntry, day: string, startHour: number) => {
    const last = hourCount - entry.hours + 1;
    const hour = Math.max(1, Math.min(last, startHour));
    setTarget((t) => {
      if (entry.day === day && entry.startHour === hour) return undefined;
      return t?.day === day && t.startHour === hour ? t : { day, startHour: hour };
    });
  }, [hourCount]);

  const editing = useMemo<SheetEditing | undefined>(() => {
    if (!enabled) return undefined;
    const markState = (): MoveTarget['state'] =>
      checking || !preview ? 'checking' : brokenHard(preview).length > 0 ? 'bad' : 'good';
    return {
      selected: selected?.lessonId,
      target: selected && target ? { ...target, hours: selected.hours, state: markState() } : undefined,
      onSelect: (entry) => {
        if (selected?.lessonId === entry.lessonId) return;
        setSelected(entry);
        setTarget(undefined);
        setMessage(undefined);
      },
      onTarget: (lessonId, day, startHour) => {
        if (selected?.lessonId === lessonId) moveTo(selected, day, startHour);
      },
      onNudge: (entry, days, hours) => {
        const order = dayOrder;
        const from = target ?? { day: entry.day, startHour: entry.startHour };
        const index = Math.max(0, Math.min(order.length - 1, order.indexOf(from.day) + days));
        moveTo(entry, order[index] ?? from.day, from.startHour + hours);
      },
      onCancel: cancel,
    };
  }, [enabled, selected, target, preview, checking, dayOrder, moveTo, cancel]);

  const call = async (work: () => Promise<string>) => {
    setBusy(true);
    setError(undefined);
    try {
      setMessage(await work());
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    call(async () => {
      if (!runId || !selected || !target) return '';
      const result = unwrap(
        await api.POST('/api/timetables/{timetableId}/moves', {
          params: { path: { timetableId: runId } },
          body: { lessonId: selected.lessonId, day: target.day, startHour: target.startHour, version: version ?? 0, preview: false },
        }),
      );
      setVersion(result.version);
      setHistory((h) => [
        ...h,
        { lessonId: selected.lessonId, subject: selected.subject, day: selected.day, startHour: selected.startHour },
      ]);
      cancel();
      onSaved();
      return `Преместването на „${selected.subject}“ е запазено. Оценка: ${result.score}.`;
    });

  const undo = () =>
    call(async () => {
      const last = history.at(-1);
      if (!runId || !last) return '';
      const result = unwrap(
        await api.POST('/api/timetables/{timetableId}/moves', {
          params: { path: { timetableId: runId } },
          body: { lessonId: last.lessonId, day: last.day, startHour: last.startHour, version: version ?? 0, preview: false },
        }),
      );
      setVersion(result.version);
      setHistory((h) => h.slice(0, -1));
      cancel();
      onSaved();
      return `Преместването на „${last.subject}“ е отменено. Оценка: ${result.score}.`;
    });

  const pin = (pinned: boolean) =>
    call(async () => {
      if (!runId || !selected) return '';
      const status = unwrap(
        await api.POST('/api/timetables/{timetableId}/pins', {
          params: { path: { timetableId: runId } },
          body: { lessonIds: [selected.lessonId], pinned, version: version ?? 0 },
        }),
      );
      setVersion(status.version);
      onSaved();
      return pinned
        ? `„${selected.subject}“ е закрепено и няма да се мести при ново генериране.`
        : `„${selected.subject}“ вече не е закрепено.`;
    });

  const solveAgain = () =>
    call(async () => {
      if (!run) return '';
      const started = unwrap(
        await api.POST('/api/timetables', { body: { datasetId: run.datasetId, fromTimetableId: run.id } }),
      );
      onSolving(started);
      return 'Генерирането отново започна: закрепените занятия остават на местата си.';
    });

  return { editing, selected, target, preview, checking, busy, error, message, history, save, undo, pin, solveAgain, cancel, moveTo };
}

export type LessonEditorState = ReturnType<typeof useLessonEditor>;

function dayLabel(grid: TimeGrid, day: string) {
  return grid.days.find((d) => d.day === day)?.label ?? day;
}

function hourLabel(grid: TimeGrid, startHour: number) {
  return grid.hours.find((h) => h.index === startHour)?.start ?? String(startHour);
}

/** One rule that changed with the previewed move, in words. */
function ChangeLine({ change }: { change: RuleChange }) {
  const severity = change.worse ? (change.hard ? 'error' : 'warning') : 'success';
  const kind = change.hard ? 'твърдо' : 'меко';
  const verb = change.worse ? 'се нарушава повече' : 'се подобрява';
  return (
    <Alert severity={severity}>
      {change.rule} {change.constraint} ({kind}) {verb}: {change.matchesBefore} → {change.matches} пъти.
      {change.worse && change.examples.length > 0 && ` ${change.examples.slice(0, 3).join('; ')}`}
    </Alert>
  );
}

/**
 * The editing bar above the sheets: undo and solve again, and for the held class its details, the
 * place to move it to, the rules that change there and the save, with a confirmation when a hard
 * rule gets broken.
 */
export function MovePanel({ editor, grid }: { editor: LessonEditorState; grid: TimeGrid }) {
  const { selected, target, preview, checking, busy, error, message, history } = editor;
  const [confirming, setConfirming] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const hard = brokenHard(preview);
  const last = history.at(-1);
  const place = target ?? (selected && { day: selected.day, startHour: selected.startHour });

  const save = () => {
    if (hard.length > 0) {
      setAccepted(false);
      setConfirming(true);
    } else {
      void editor.save();
    }
  };

  return (
    <Paper sx={{ p: 2, position: 'sticky', top: 0, zIndex: 2 }} aria-label="Редактиране на разписа" component="section">
      <Stack spacing={1}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: { md: 'center' } }}>
          <Typography variant="body2" sx={{ flexGrow: 1 }}>
            {selected
              ? 'Плъзнете занятието до ново място или го местете със стрелките (← → час, ↑ ↓ ден); Esc отказва.'
              : 'Изберете занятие с мишката или с Enter, за да го преместите.'}
          </Typography>
          <Button variant="outlined" startIcon={<UndoIcon />} disabled={!last || busy} onClick={() => void editor.undo()}>
            {last ? `Отмени последното (${last.subject})` : 'Отмени последното'}
          </Button>
          <Button variant="outlined" disabled={busy} onClick={() => void editor.solveAgain()}>
            Генерирай отново
          </Button>
        </Stack>
        {busy && <LinearProgress aria-label="Запазване" />}
        {error && <Alert severity="error">Промяната не е възможна. {error}</Alert>}
        {message && <Alert severity="success">{message}</Alert>}
        {selected && place && (
          <Stack spacing={1}>
            <Typography>
              <b>{selected.subject}</b> ({selected.typeLabel}) — {selected.teacher}, зала {selected.room}; сега:{' '}
              {dayLabel(grid, selected.day)}, {hourLabel(grid, selected.startHour)}, {selected.hours} ч.
            </Typography>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: { md: 'center' } }}>
              <TextField
                select
                size="small"
                label="Нов ден"
                value={place.day}
                onChange={(e) => editor.moveTo(selected, e.target.value, place.startHour)}
                sx={{ minWidth: 160 }}
              >
                {grid.days.map((d) => (
                  <MenuItem key={d.day} value={d.day}>
                    {d.label}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                size="small"
                label="Нов начален час"
                value={place.startHour}
                onChange={(e) => editor.moveTo(selected, place.day, Number(e.target.value))}
                sx={{ minWidth: 160 }}
              >
                {grid.hours.slice(0, grid.hours.length - selected.hours + 1).map((h) => (
                  <MenuItem key={h.index} value={h.index}>
                    {h.start}
                  </MenuItem>
                ))}
              </TextField>
              <Button variant="contained" disabled={!target || !preview || checking || busy} onClick={save}>
                Запази преместването
              </Button>
              <Button startIcon={<PushPinIcon />} disabled={busy} onClick={() => void editor.pin(true)}>
                Закрепи
              </Button>
              <Button disabled={busy} onClick={() => void editor.pin(false)}>
                Освободи
              </Button>
              <Button disabled={busy} onClick={editor.cancel}>
                Откажи
              </Button>
            </Stack>
            {target && checking && <Typography variant="body2">Проверка на правилата…</Typography>}
            {target && preview && !checking && (
              <Stack spacing={1} aria-label="Правила при преместването">
                <Typography variant="body2">
                  Оценка: {preview.scoreBefore} → {preview.score}
                  {preview.feasible ? '' : ' (има нарушени твърди правила)'}
                </Typography>
                {preview.changes.length === 0 && <Alert severity="info">Никое правило не се променя.</Alert>}
                {preview.changes.map((c) => (
                  <ChangeLine key={`${c.rule}-${c.constraint}`} change={c} />
                ))}
                <ViolationsList violations={preview.violations} />
              </Stack>
            )}
          </Stack>
        )}
      </Stack>
      <Dialog open={confirming} onClose={() => setConfirming(false)}>
        <DialogTitle>Преместването нарушава твърди правила</DialogTitle>
        <DialogContent>
          <Stack spacing={1}>
            {hard.map((c) => (
              <ChangeLine key={`${c.rule}-${c.constraint}`} change={c} />
            ))}
            <FormControlLabel
              control={<Checkbox checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />}
              label="Разбирам, че разписът няма да е допустим, и искам да запазя"
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirming(false)}>Откажи</Button>
          <Button
            color="error"
            variant="contained"
            disabled={!accepted}
            onClick={() => {
              setConfirming(false);
              void editor.save();
            }}
          >
            Запази въпреки това
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}
