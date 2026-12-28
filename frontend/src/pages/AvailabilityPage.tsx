import { Alert, Autocomplete, Button, CircularProgress, Paper, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { api, unwrap, type AvailabilitySlot, type TeacherAvailability, type TimeGrid } from '../api/client';
import { AvailabilityGrid } from '../components/AvailabilityGrid';
import { CardProgress } from '../components/CardProgress';

/** A Bulgarian message for a failed request; a reason from the server is added, raw transport text is not. */
export function failure(action: string, e: unknown): string {
  const detail = e instanceof Error ? e.message : String(e);
  const raw = detail === '' || /^HTTP \d+$/.test(detail) || /fetch|network/i.test(detail);
  return raw ? `${action} Сървърът не отговаря или върна грешка; опитайте отново.` : `${action} ${detail}`;
}

/**
 * When teachers cannot teach (a hard rule, with their imported commitments) and when they would
 * rather not or would like to (a soft rule), entered by staff per teacher (F6).
 */
export function AvailabilityPage({ grid }: { grid: TimeGrid }) {
  const [teachers, setTeachers] = useState<TeacherAvailability[]>([]);
  const [teacher, setTeacher] = useState<string | null>(null);
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setState('loading');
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

  function choose(name: string | null) {
    setTeacher(name);
    setMessage(undefined);
    setSlots(teachers.find((t) => t.teacher === name)?.slots ?? []);
  }

  async function save() {
    if (!teacher || saving) return;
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
    } catch (e) {
      setMessage({ ok: false, text: failure('Не е записано.', e) });
    } finally {
      setSaving(false);
    }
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
              <Button color="inherit" size="small" onClick={() => setAttempt((n) => n + 1)}>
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
            onChange={(_, value) => choose(value)}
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
            <AvailabilityGrid grid={grid} slots={slots} onChange={setSlots} />
            <Stack direction="row" spacing={2}>
              <Button
                variant="contained"
                disabled={saving}
                startIcon={saving ? <CircularProgress size={16} color="inherit" aria-label="Записване" /> : undefined}
                onClick={() => void save()}
              >
                Запази
              </Button>
            </Stack>
          </>
        )}
        {message && <Alert severity={message.ok ? 'success' : 'error'}>{message.text}</Alert>}
      </Stack>
    </Paper>
  );
}
