import PushPinIcon from '@mui/icons-material/PushPin';
import UndoIcon from '@mui/icons-material/Undo';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, api, unwrap, type LessonRoom, type Schemas, type Sheet, type SheetEntry, type TimeGrid, type TimetableStatus } from '../api/client';
import { describeError, withRequestNumber } from '../lib/errors';
import { withReadableDates } from '../lib/format';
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
  /** The former room, only when the move changed it. */
  roomId?: string;
}

/** Where the held class would go: a day, a start hour and a room. */
interface Place {
  day: string;
  startHour: number;
  room: string;
}

/** Wait after the last place a class was held over before asking the server about it. */
const PREVIEW_DELAY = 250;

/** An editing action that talks to the server; its button shows that it runs. */
export type EditAction = 'save' | 'undo' | 'pin' | 'unpin' | 'solve' | 'reload';

/**
 * The academic hours at which a weekly class of the given length may start (R1), within the day.
 * Without the lists of the server (an older grid) every hour that fits counts.
 */
export function startHoursFor(grid: TimeGrid, hours: number): number[] {
  const last = (grid.hours?.length ?? 0) - hours + 1;
  const starts = (hours >= 3 ? grid.longClassStartHours : grid.classStartHours) ?? grid.hours?.map((h) => h.index) ?? [];
  return starts.filter((h) => h >= 1 && h <= last);
}

/** The valid start nearest to an hour: the one whose class covers it, else the first one after it. */
export function snapStart(starts: number[], hour: number, hours: number): number {
  const before = starts.filter((s) => s <= hour);
  const covering = before.at(-1);
  if (covering !== undefined && covering + hours > hour) return covering;
  return starts.find((s) => s > hour) ?? covering ?? hour;
}

/** The sentence for a conflict whose answer carries no reason. */
export const EDIT_CONFLICT =
  'Междувременно друг потребител е променил или публикувал разписа. Заредете го отново, за да видите новото състояние.';

/** Why an editing call or the reload after a conflict failed. */
interface EditError {
  text: string;
  /** The stored timetable is not the one on the screen (409): only reading it again helps. */
  conflict: boolean;
}

/**
 * The sentence for a refused change. The editing endpoints state in Bulgarian why a place is not
 * allowed (400: R1, R9, R12) and why the timetable cannot be changed (409: a newer version, or no
 * longer a draft), so that reason is shown instead of the general sentence. A place that is not
 * allowed is an answer to the preview, not a failure to report, so its reason has no request number.
 */
function describeRefusal(e: unknown): string {
  if (e instanceof ApiError && [400, 409].includes(e.status) && !e.message.startsWith('HTTP ')) {
    const reason = withReadableDates(e.message);
    return e.status === 409 ? withRequestNumber(reason, e) : reason;
  }
  return describeError(e, { 409: EDIT_CONFLICT });
}

function editError(e: unknown): EditError {
  const conflict = e instanceof ApiError && e.status === 409;
  return { text: `Промяната не е възможна. ${conflict ? describeRefusal(e) : describeError(e)}`, conflict };
}

/** The class with this pin; the same object when nothing changes, so nothing is drawn again. */
function withPin(entry: SheetEntry, pinned: boolean): SheetEntry {
  return !!entry.pinned === pinned ? entry : { ...entry, pinned };
}

/** The room a move to `to` sends: left out when the class stays in its room. */
function roomChange(from: string | undefined, to: string): { roomId?: string } {
  return from === to ? {} : { roomId: to };
}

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
  sheets,
  enabled,
  onSaved,
  onReload,
  onSolving,
}: {
  run?: TimetableStatus;
  grid: TimeGrid;
  /** The sheets on the screen; the held class takes its pin from them whenever they are read again. */
  sheets?: Sheet[];
  enabled: boolean;
  /** Something was saved: the sheets and the run must be read again. */
  onSaved: () => void;
  /** Reads the sheets and the run again after a conflict; rejects when the run could not be read. */
  onReload: () => Promise<void>;
  /** A new run started from this one. */
  onSolving: (run: TimetableStatus) => void;
}) {
  const runId = run?.id;
  const shownRun = useRef(runId);
  // With the drawing, not after it: a late answer may come before the other effects run (#518).
  useLayoutEffect(() => {
    shownRun.current = runId;
  }, [runId]);
  const [selected, setSelected] = useState<SheetEntry>();
  const [target, setTarget] = useState<Place>();
  /** The running action of each timetable: its end must not end an action of another one. */
  const [running, setRunning] = useState<Partial<Record<string, EditAction>>>({});
  const runKey = runId ?? '';
  const busy = running[runKey];
  const [error, setError] = useState<EditError>();
  const [message, setMessage] = useState<string>();
  /** Whether the message belongs to the buttons of the held class or to the bar above it (design D8.1). */
  const [aboutClass, setAboutClass] = useState(false);
  const [version, setVersion] = useState(run?.version);
  const [history, setHistory] = useState<SavedMove[]>([]);

  // These resets happen while rendering, so nothing is drawn with the values of the former timetable (#518).
  const [listed, setListed] = useState({ runId, version: run?.version });
  if (listed.runId !== runId || listed.version !== run?.version) {
    setListed({ runId, version: run?.version });
    // The version of the server replaces the one held since the last change by hand.
    setVersion(run?.version);
    if (listed.runId !== runId) {
      setSelected(undefined);
      setTarget(undefined);
      setHistory([]);
      setMessage(undefined);
      setError(undefined);
    }
  }

  // The newly read sheets say whether the held class is pinned; a filter may have left the class out.
  const [readSheets, setReadSheets] = useState(sheets);
  if (readSheets !== sheets) {
    setReadSheets(sheets);
    setSelected((held) => {
      const read = held && sheets?.flatMap((s) => s.entries).find((e) => e.lessonId === held.lessonId);
      return read ? withPin(held, !!read.pinned) : held;
    });
  }

  // The preview of the place the class is held over, asked once the class rests there.
  const heldId = selected?.lessonId;
  const heldRoom = selected?.room;
  // What is asked, a new object for every change, so an answer is never shown for another place.
  const [question, setQuestion] = useState({ runId, heldId, heldRoom, target, version });
  const asking = !!runId && !!heldId && !!target && version !== undefined;
  /** The last question that has ended: with the preview, with the reason of a refusal, or with another error. */
  const [answered, setAnswered] = useState<{ question: typeof question; preview?: MoveResult; refused?: string; failure?: EditError }>();
  /** The last answer whose failure was looked at. */
  const [seen, setSeen] = useState(answered);
  if (question.runId !== runId || question.heldId !== heldId || question.target !== target || question.version !== version) {
    setQuestion({ runId, heldId, heldRoom, target, version });
    if (asking) setError(undefined);
  } else if (seen !== answered) {
    setSeen(answered);
    // Only the failure of the present question is shown; like every error it then stays until the next action or question.
    if (answered?.failure && answered.question === question) {
      setAboutClass(true);
      setError(answered.failure);
    }
  }
  const answer = answered?.question === question ? answered : undefined;
  const preview = answer?.preview;
  /** Why the server refused the previewed place, when it did. */
  const refused = answer?.refused;
  const checking = asking && !answer;
  useEffect(() => {
    const { runId, heldId, heldRoom, target, version } = question;
    if (!runId || !heldId || !target || version === undefined) return;
    let current = true;
    const timer = setTimeout(() => {
      api
        .POST('/api/timetables/{timetableId}/moves', {
          params: { path: { timetableId: runId } },
          body: {
            lessonId: heldId,
            day: target.day,
            startHour: target.startHour,
            ...roomChange(heldRoom, target.room),
            version,
            preview: true,
          },
        })
        .then((r) => current && setAnswered({ question, preview: unwrap(r) }))
        .catch((e: unknown) => {
          if (!current) return;
          const refusal = e instanceof ApiError && e.status === 400;
          setAnswered(refusal ? { question, refused: describeRefusal(e) } : { question, failure: editError(e) });
        });
    }, PREVIEW_DELAY);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [question]);

  // The rooms the held class may use where it is held, read again for another class, place or version, not for another room.
  const day = target?.day ?? selected?.day;
  const startHour = target?.startHour ?? selected?.startHour;
  const [roomsQuestion, setRoomsQuestion] = useState({ runId, heldId, day, startHour, version });
  /** The last question about rooms that has ended, with the rooms or with the reason why there are none. */
  const [roomsAnswered, setRoomsAnswered] = useState<{ question: typeof roomsQuestion; rooms?: LessonRoom[]; failure?: string }>();
  if (
    roomsQuestion.runId !== runId ||
    roomsQuestion.heldId !== heldId ||
    roomsQuestion.day !== day ||
    roomsQuestion.startHour !== startHour ||
    roomsQuestion.version !== version
  ) {
    setRoomsQuestion({ runId, heldId, day, startHour, version });
  }
  const roomsAnswer = roomsAnswered?.question === roomsQuestion ? roomsAnswered : undefined;
  useEffect(() => {
    const { runId, heldId, day, startHour } = roomsQuestion;
    if (!runId || !heldId || day === undefined || startHour === undefined) return;
    let current = true;
    const timer = setTimeout(() => {
      api
        .GET('/api/timetables/{timetableId}/lesson-rooms', {
          params: { path: { timetableId: runId }, query: { lessonId: heldId, day, startHour } },
        })
        .then((r) => current && setRoomsAnswered({ question: roomsQuestion, rooms: unwrap(r) }))
        .catch((e: unknown) => current && setRoomsAnswered({ question: roomsQuestion, failure: describeRefusal(e) }));
    }, PREVIEW_DELAY);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [roomsQuestion]);

  const cancel = useCallback(() => {
    setSelected(undefined);
    setTarget(undefined);
  }, []);

  /** Sets or ends the action of the timetable this call was made for, also when another one is shown. */
  const setBusy = (action?: EditAction) => setRunning((r) => ({ ...r, [runKey]: action }));
  /** Whether the timetable a call was made for is still the shown one; a late answer must not change another. */
  const isShown = () => shownRun.current === runId;

  /**
   * Reads the timetable again after a conflict. The held class and the undo list belong to the old
   * version. The conflict and its button stay until the new version is here, since a failed reload
   * leaves the old one on the screen.
   */
  const reload = async () => {
    cancel();
    setHistory([]);
    setMessage(undefined);
    setAboutClass(false);
    setBusy('reload');
    let failure: EditError | undefined;
    try {
      await onReload();
    } catch (e) {
      failure = { text: `Разписът не може да бъде зареден отново. ${describeError(e)}`, conflict: true };
    }
    // Another timetable chosen meanwhile has its own messages.
    if (isShown()) setError(failure);
    setBusy(undefined);
  };

  // The grid comes from the server; until it arrives it may lack its hours and days.
  const dayOrder = useMemo(() => grid.days?.map((d) => d.day) ?? [], [grid.days]);
  const startsOf = useCallback((entry: SheetEntry) => startHoursFor(grid, entry.hours), [grid]);
  /** Holds the class over a place; without a room it keeps the one chosen before. */
  const moveTo = useCallback((entry: SheetEntry, day: string, startHour: number, newRoom?: string) => {
    // A new place makes the result of the last action stale. The preview does not clear it, since a
    // pin changes the version and so starts a preview, which would wipe the pin result (D8.1).
    setMessage(undefined);
    const hour = entry.startHour === startHour ? startHour : snapStart(startsOf(entry), startHour, entry.hours);
    setTarget((t) => {
      const room = newRoom ?? t?.room ?? entry.room;
      if (entry.day === day && entry.startHour === hour && entry.room === room) return undefined;
      return t?.day === day && t.startHour === hour && t.room === room ? t : { day, startHour: hour, room };
    });
  }, [startsOf]);

  const editing = useMemo<SheetEditing | undefined>(() => {
    if (!enabled) return undefined;
    const markState = (): MoveTarget['state'] =>
      refused
        ? 'refused'
        : checking
          ? 'checking'
          : !preview
            ? error ? 'failed' : 'checking'
            : brokenHard(preview).length > 0 ? 'bad' : 'good';
    return {
      selected: selected?.lessonId,
      target: selected && target ? { day: target.day, startHour: target.startHour, hours: selected.hours, state: markState() } : undefined,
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
        // Left and right step to the previous or next start the class may use (R1).
        const starts = startsOf(entry);
        const hour =
          hours > 0
            ? (starts.find((s) => s > from.startHour) ?? from.startHour)
            : hours < 0
              ? (starts.filter((s) => s < from.startHour).at(-1) ?? from.startHour)
              : from.startHour;
        moveTo(entry, order[index] ?? from.day, hour);
      },
      onCancel: cancel,
    };
  }, [enabled, selected, target, preview, checking, refused, error, dayOrder, startsOf, moveTo, cancel]);

  const call = async (action: EditAction, work: () => Promise<string>) => {
    setBusy(action);
    setError(undefined);
    setMessage(undefined);
    let done: string | undefined;
    let failure: EditError | undefined;
    try {
      done = await work();
    } catch (e) {
      failure = editError(e);
    }
    if (isShown()) {
      setAboutClass(action !== 'undo' && action !== 'solve');
      setMessage(done);
      setError(failure);
    }
    setBusy(undefined);
  };

  const save = () =>
    call('save', async () => {
      if (!runId || !selected || !target) return '';
      const result = unwrap(
        await api.POST('/api/timetables/{timetableId}/moves', {
          params: { path: { timetableId: runId } },
          body: {
            lessonId: selected.lessonId,
            day: target.day,
            startHour: target.startHour,
            ...roomChange(selected.room, target.room),
            version: version ?? 0,
            preview: false,
          },
        }),
      );
      if (isShown()) {
        setVersion(result.version);
        setHistory((h) => [
          ...h,
          {
            lessonId: selected.lessonId,
            subject: selected.subject,
            day: selected.day,
            startHour: selected.startHour,
            ...roomChange(target.room, selected.room),
          },
        ]);
        cancel();
      }
      // Also after a late answer: the list must get the new version of the timetable that was changed.
      onSaved();
      return `Преместването на „${selected.subject}“ е запазено. Оценка: ${result.score}.`;
    });

  const undo = () =>
    call('undo', async () => {
      const last = history.at(-1);
      if (!runId || !last) return '';
      const result = unwrap(
        await api.POST('/api/timetables/{timetableId}/moves', {
          params: { path: { timetableId: runId } },
          body: {
            lessonId: last.lessonId,
            day: last.day,
            startHour: last.startHour,
            roomId: last.roomId,
            version: version ?? 0,
            preview: false,
          },
        }),
      );
      if (isShown()) {
        setVersion(result.version);
        setHistory((h) => h.slice(0, -1));
        cancel();
      }
      onSaved();
      return `Преместването на „${last.subject}“ е отменено. Оценка: ${result.score}.`;
    });

  const pin = (pinned: boolean) =>
    call(pinned ? 'pin' : 'unpin', async () => {
      if (!runId || !selected) return '';
      const status = unwrap(
        await api.POST('/api/timetables/{timetableId}/pins', {
          params: { path: { timetableId: runId } },
          body: { lessonIds: [selected.lessonId], pinned, version: version ?? 0 },
        }),
      );
      if (isShown()) {
        setVersion(status.version);
        // At once, so the button fits also while the sheets are read again or when that fails.
        setSelected((held) => (held?.lessonId === selected.lessonId ? withPin(held, pinned) : held));
      }
      onSaved();
      return pinned
        ? `„${selected.subject}“ е закрепено и няма да се мести при ново генериране.`
        : `„${selected.subject}“ вече не е закрепено.`;
    });

  const solveAgain = () =>
    call('solve', async () => {
      if (!run) return '';
      const started = unwrap(
        await api.POST('/api/timetables', { body: { datasetId: run.datasetId, fromTimetableId: run.id } }),
      );
      onSolving(started);
      return 'Генерирането отново започна: закрепените занятия остават на местата си.';
    });

  /** The rooms the server names for the held class at its place; undefined until they are read. */
  const rooms = roomsAnswer?.rooms;
  /** Why the rooms could not be read, when they could not. */
  const roomsFailure = roomsAnswer?.failure;

  return { editing, selected, target, rooms, roomsFailure, preview, checking, refused, busy, error, message, aboutClass, history, save, undo, pin, solveAgain, reload, cancel, moveTo };
}

export type LessonEditorState = ReturnType<typeof useLessonEditor>;

function dayLabel(grid: TimeGrid, day: string) {
  return grid.days.find((d) => d.day === day)?.label ?? day;
}

function hourLabel(grid: TimeGrid, startHour: number) {
  return grid.hours.find((h) => h.index === startHour)?.start ?? String(startHour);
}

/**
 * The rooms to choose from, in the order of the server. The present and the chosen room are always
 * among them, also while the rooms load or when the server does not name them.
 */
function roomOptions(rooms: LessonRoom[] | undefined, present: string, chosen: string): { id: string; label: string }[] {
  const named = rooms?.map((r) => ({ id: r.id, label: `${r.id} — ${r.capacity} места${r.free ? '' : ', заета'}` })) ?? [];
  const missing = [...new Set([present, chosen])].filter((id) => !named.some((r) => r.id === id));
  return [...missing.map((id) => ({ id, label: id })), ...named];
}

/** One rule that changed with the previewed move, in words. */
function ChangeLine({ change }: { change: RuleChange }) {
  const severity = change.worse ? (change.hard ? 'error' : 'warning') : 'success';
  const kind = change.hard ? 'твърдо' : 'меко';
  const verb = change.worse ? 'се нарушава повече' : 'се подобрява';
  return (
    <Alert severity={severity}>
      {change.rule} {change.constraint} ({kind}) {verb}: {change.matchesBefore} → {change.matches} пъти.
      {change.worse && change.examples.length > 0 && ` ${withReadableDates(change.examples.slice(0, 3).join('; '))}`}
    </Alert>
  );
}

/**
 * The editing bar above the sheets: undo and solve again, and for the held class its details, the
 * place to move it to, the rules that change there and the save, with a confirmation when a hard
 * rule gets broken.
 */
export function MovePanel({ editor, grid }: { editor: LessonEditorState; grid: TimeGrid }) {
  const { selected, target, rooms, roomsFailure, preview, checking, refused, busy, error, message, aboutClass, history } = editor;
  /** The icon of a button: a small spinner while its own action runs (D6.4). */
  const icon = (action: EditAction, idle?: ReactNode) =>
    busy === action ? <CircularProgress size={16} color="inherit" aria-label="Изпълнява се" /> : idle;

  const [confirming, setConfirming] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const hard = brokenHard(preview);
  const last = history.at(-1);
  const place = target ?? (selected && { day: selected.day, startHour: selected.startHour, room: selected.room });
  // Only the starts the class may use (R1), and the one it has now.
  const starts = selected ? startHoursFor(grid, selected.hours) : [];
  const startOptions = place && !starts.includes(place.startHour) ? [...starts, place.startHour].sort((a, b) => a - b) : starts;

  /** What the last action did, shown under the buttons it came from. */
  const result = (
    <>
      {error && (
        <Alert
          severity="error"
          action={
            error.conflict && (
              <Button
                color="inherit"
                size="small"
                startIcon={icon('reload')}
                disabled={!!busy}
                onClick={() => void editor.reload()}
                sx={{ whiteSpace: 'nowrap' }}
              >
                Зареди отново
              </Button>
            )
          }
        >
          {error.text}
        </Alert>
      )}
      {message && <Alert severity="success">{message}</Alert>}
    </>
  );

  const save = () => {
    if (hard.length > 0) {
      setAccepted(false);
      setConfirming(true);
    } else {
      void editor.save();
    }
  };

  return (
    <Paper
      // Stays in view while moving on wide screens, scrolling inside itself; on phones (no editing there)
      // it is part of the page, so the sheets below stay reachable (D10.1).
      sx={{ p: 2, position: { md: 'sticky' }, top: { md: 0 }, zIndex: 2, maxHeight: { md: '50vh' }, overflowY: { md: 'auto' } }}
      aria-label="Редактиране на разписа"
      component="section"
    >
      <Stack spacing={1}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: { md: 'center' } }}>
          <Typography variant="body2" sx={{ flexGrow: 1 }}>
            {selected
              ? 'Плъзнете занятието до ново място или го местете със стрелките (← → час, ↑ ↓ ден); Esc отказва.'
              : 'Изберете занятие с мишката или с Enter, за да го преместите.'}
          </Typography>
          <Button variant="outlined" startIcon={icon('undo', <UndoIcon />)} disabled={!last || !!busy} onClick={() => void editor.undo()}>
            {last ? `Отмени последното (${last.subject})` : 'Отмени последното'}
          </Button>
          <Button variant="outlined" startIcon={icon('solve')} disabled={!!busy} onClick={() => void editor.solveAgain()}>
            Генерирай отново
          </Button>
        </Stack>
        {!(aboutClass && selected) && result}
        {selected && place && (
          <Stack spacing={1}>
            <Typography>
              <b>{selected.subject}</b> ({selected.typeLabel}) — {selected.teacher}, зала {selected.room}; сега:{' '}
              {dayLabel(grid, selected.day)}, {hourLabel(grid, selected.startHour)}, {selected.hours} ч.
            </Typography>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} useFlexGap sx={{ flexWrap: 'wrap', alignItems: { md: 'center' } }}>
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
                {startOptions.map((index) => (
                  <MenuItem key={index} value={index}>
                    {hourLabel(grid, index)}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                size="small"
                label="Нова зала"
                value={place.room}
                disabled={!rooms && !roomsFailure}
                onChange={(e) => editor.moveTo(selected, place.day, place.startHour, e.target.value)}
                // Wide enough for a room with its seats, so nothing moves when they are read (D9.2).
                sx={{ minWidth: 260 }}
              >
                {roomOptions(rooms, selected.room, place.room).map((r) => (
                  <MenuItem key={r.id} value={r.id}>
                    {r.label}
                  </MenuItem>
                ))}
              </TextField>
              <Box sx={{ flexGrow: 1, display: { xs: 'none', md: 'block' } }} />
              {/* Text actions first, the main action last and rightmost (D6.2). */}
              {/* One button for both, so the keyboard focus stays on it when it changes. */}
              <Button
                startIcon={icon(selected.pinned ? 'unpin' : 'pin', <PushPinIcon />)}
                disabled={!!busy}
                onClick={() => void editor.pin(!selected.pinned)}
              >
                {selected.pinned ? 'Освободи' : 'Закрепи'}
              </Button>
              <Button disabled={!!busy} onClick={editor.cancel}>
                Отказ
              </Button>
              <Button
                variant="contained"
                startIcon={icon('save')}
                disabled={!target || !preview || checking || !!busy}
                onClick={save}
              >
                Запази преместването
              </Button>
            </Stack>
            {roomsFailure && (
              <Alert severity="warning">
                Залите за това занятие не могат да бъдат заредени; денят и часът могат да се сменят и без тях. {roomsFailure}
              </Alert>
            )}
            {aboutClass && result}
            {target && refused && (
              <Alert severity="error">Това място не е допустимо: {refused}</Alert>
            )}
            {target && checking && <Typography variant="body2">Проверка на правилата…</Typography>}
            {target && preview && !checking && (
              <Stack spacing={1} aria-label="Правила при преместването">
                <Typography variant="body2">
                  Оценка: {preview.scoreBefore} → {preview.score}
                  {preview.hardScore < 0 ? ' (има нарушени твърди правила)' : ''}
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
          <Button onClick={() => setConfirming(false)}>Отказ</Button>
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
