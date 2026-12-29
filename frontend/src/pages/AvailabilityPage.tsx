import { Alert, Autocomplete, Button, CircularProgress, Paper, Stack, TextField, Typography } from '@mui/material';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, unwrap, type AvailabilitySlot, type TeacherAvailability, type TimeGrid } from '../api/client';
import { AvailabilityGrid } from '../components/AvailabilityGrid';
import { CardProgress } from '../components/CardProgress';
import { UnsavedDialog } from '../components/UnsavedDialog';
import { withRequestNumber } from '../lib/errors';

/** Asks the user about unsaved changes and calls `go` once they are saved or given up; never when the user stays. */
export type AskFirst = (go: () => void) => void;

/** True when both hold the same hours with the same kinds, in any order. */
function sameSlots(a: AvailabilitySlot[], b: AvailabilitySlot[]): boolean {
  const entries = new Set(a.map((s) => `${s.day}/${s.hour}/${s.kind}`));
  return a.length === b.length && b.every((s) => entries.has(`${s.day}/${s.hour}/${s.kind}`));
}

/** A Bulgarian message for a failed request; a Bulgarian reason of the server is added, any other text is not (D8.2). */
export function failure(action: string, e: unknown): string {
  const detail = e instanceof Error ? e.message : String(e);
  const reason = /[а-я]/i.test(detail) ? detail : 'Сървърът не отговаря или върна грешка; опитайте отново.';
  return withRequestNumber(`${action} ${reason}`, e);
}

/**
 * When teachers cannot teach (a hard rule, with their imported commitments) and when they would
 * rather not or would like to (a soft rule), entered by staff per teacher (F6). While hours are
 * unsaved, `onUnsaved` holds the question to ask before the page is left; otherwise it gets undefined.
 */
export function AvailabilityPage({
  grid,
  onUnsaved,
}: {
  grid: TimeGrid;
  onUnsaved?: (ask: AskFirst | undefined) => void;
}) {
  const [teachers, setTeachers] = useState<TeacherAvailability[]>([]);
  const [teacher, setTeacher] = useState<string | null>(null);
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // What the user wanted to do when the question about unsaved hours came up.
  const [pending, setPending] = useState<() => void>();
  const unsaved = useMemo(
    () => teacher !== null && !sameSlots(slots, teachers.find((t) => t.teacher === teacher)?.slots ?? []),
    [teacher, teachers, slots],
  );
  const ask = useCallback<AskFirst>((go) => setPending(() => go), []);

  useEffect(() => {
    if (!unsaved) return;
    // The browser asks with its own words when the tab is closed or reloaded.
    const onClose = (e: BeforeUnloadEvent) => e.preventDefault();
    globalThis.addEventListener('beforeunload', onClose);
    onUnsaved?.(ask);
    return () => {
      globalThis.removeEventListener('beforeunload', onClose);
      onUnsaved?.(undefined);
    };
  }, [unsaved, ask, onUnsaved]);

  useEffect(() => {
    let live = true;
    api
      .GET('/api/teacher-availability')
      .then((r) => {
        if (!live) return;
        setTeachers(unwrap(r));
        setState('ready');
      })
      .catch(() => live && setState('failed'));
    return () => {
      live = false;
    };
  }, [attempt]);

  function retry() {
    setState('loading');
    setAttempt((n) => n + 1);
  }

  function choose(name: string | null) {
    setTeacher(name);
    setMessage(undefined);
    setSlots(teachers.find((t) => t.teacher === name)?.slots ?? []);
  }

  function paintSlots(next: AvailabilitySlot[]) {
    setSlots(next);
    // "Записано." is no longer true for what is on the screen; an error stays until the next save.
    setMessage((m) => (m?.ok ? undefined : m));
  }

  /** True when the hours are stored. */
  async function save(): Promise<boolean> {
    if (!teacher || saving) return false;
    setSaving(true);
    setMessage(undefined);
    try {
      const saved = unwrap(
        await api.PUT('/api/teacher-availability', {
          body: { teacher, slots },
        }),
      );
      setTeachers((all) => [...all.filter((t) => t.teacher !== saved.teacher), saved]);
      // An hour painted while the answer was on its way stays.
      setSlots((current) => (current === slots ? saved.slots : current));
      setMessage({ ok: true, text: 'Записано.' });
      return true;
    } catch (e) {
      setMessage({ ok: false, text: failure('Не е записано.', e) });
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function saveAndGo() {
    // A save started before the question may have stored everything meanwhile.
    const stored = !unsaved || (await save());
    setPending(undefined);
    if (!stored) return;
    pending?.();
    // The success belongs to the teacher before; on another page nobody sees it (D8.1).
    setMessage({ ok: true, text: `Записано за ${teacher}.` });
  }

  return (
    <Paper sx={{ p: 2, position: 'relative' }}>
      {state === 'loading' && <CardProgress label="Зареждане на преподавателите" />}
      <Typography variant="h6" gutterBottom>
        Заетост и желания на преподавателите
      </Typography>
      <Stack spacing={2}>
        {state === 'failed' && (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={retry}>
                Опитай отново
              </Button>
            }
          >
            Преподавателите не могат да се заредят. Сървърът не отговаря или върна грешка.
          </Alert>
        )}
        {state === 'ready' && teachers.length === 0 && (
          <Alert severity="info">
            Още няма преподаватели. Заредете перфокарти в раздел „Импорт“; преподавателите от тях се появяват тук.
          </Alert>
        )}
        {state === 'ready' && teachers.length > 0 && (
          <Autocomplete
            options={teachers.map((t) => t.teacher).sort((a, b) => a.localeCompare(b, 'bg'))}
            value={teacher}
            disabled={saving}
            onChange={(_, value) => (unsaved ? ask(() => choose(value)) : choose(value))}
            sx={{ maxWidth: 480 }}
            noOptionsText="Няма такъв преподавател"
            renderInput={(params) => <TextField {...params} label="Преподавател" />}
          />
        )}
        {teacher && (
          <>
            <Typography variant="body2">
              „Невъзможно“ е задължително правило; „Нежелано“ и „Предпочитано“ са желания и неспазените се показват при
              резултата. Въведеното се пази по име и при нов импорт.
            </Typography>
            <AvailabilityGrid grid={grid} slots={slots} onChange={paintSlots} />
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
              <Button
                variant="contained"
                disabled={saving}
                startIcon={saving ? <CircularProgress size={16} color="inherit" aria-label="Записване" /> : undefined}
                onClick={() => void save()}
              >
                Запази
              </Button>
              <Typography variant="body2" role="status">
                {unsaved && 'Има незаписани промени'}
              </Typography>
            </Stack>
          </>
        )}
        {message && <Alert severity={message.ok ? 'success' : 'error'}>{message.text}</Alert>}
      </Stack>
      <UnsavedDialog
        open={pending !== undefined}
        text={`Часовете на ${teacher} са променени, но не са записани. Да се запишат ли, преди да продължите?`}
        saving={saving}
        onSave={() => void saveAndGo()}
        onDiscard={() => {
          setPending(undefined);
          pending?.();
        }}
        onStay={() => setPending(undefined)}
      />
    </Paper>
  );
}
