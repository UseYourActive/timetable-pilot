import {
  Alert,
  Box,
  Button,
  IconButton,
  LinearProgress,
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
import { api, ApiError, unwrap, type Schemas } from '../api/client';
import { describeError } from '../lib/errors';

type Day = Schemas['NonTeachingDay'];

/** The suggested days that are not in the list yet (compared by first day), added to it, sorted. */
export function addMissing(days: Day[], suggested: Day[]): Day[] {
  const taken = new Set(days.map((d) => d.firstDay));
  return [...days, ...suggested.filter((d) => !taken.has(d.firstDay))].sort((a, b) =>
    a.firstDay.localeCompare(b.firstDay),
  );
}

/**
 * A Bulgarian sentence for a failed call. The calendar's own refusals (400 with a detail, such as an
 * overlap) are in Bulgarian and shown as they are; everything else gets the sentence of its status.
 */
export function calendarError(action: string, e: unknown): string {
  if (e instanceof ApiError && e.status === 400 && !/^HTTP \d+$/.test(e.message)) return `${action} ${e.message}`;
  return `${action} ${describeError(e)}`;
}

/** Why the list cannot be saved as it is, or undefined when every row has a name and a first day. */
export function incomplete(days: Day[]): string | undefined {
  const index = days.findIndex((d) => d.name.trim() === '' || d.firstDay === '');
  return index < 0 ? undefined : `Ред ${index + 1} няма име или начална дата. Попълнете го или го премахнете.`;
}

/**
 * The academic calendar (F6): holidays and other non-teaching days, as single days or ranges. Nothing
 * dated (part-time classes, exams, calendar files) is planned or exported on them. Staff can add the
 * Bulgarian public holidays of a year, check them and save the whole list.
 */
export function NonTeachingDays({ onSaved }: { onSaved?: () => void }) {
  const [days, setDays] = useState<Day[]>([]);
  // A save replaces the whole list, so nothing can be saved before the stored list has loaded.
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [saving, setSaving] = useState(false);
  const [year, setYear] = useState(String(new Date().getFullYear() + 1));
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();

  useEffect(() => {
    api
      .GET('/api/non-teaching-days')
      .then((r) => {
        setDays(unwrap(r));
        setState('ready');
      })
      .catch((e: unknown) => {
        setState('failed');
        setMessage({
          ok: false,
          text: calendarError('Неучебните дни не са заредени.', e),
        });
      });
  }, []);

  function change(index: number, patch: Partial<Day>) {
    setDays(days.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  }

  async function suggest() {
    try {
      const suggested = unwrap(
        await api.GET('/api/non-teaching-days/public-holidays', {
          params: { query: { year: Number(year) } },
        }),
      );
      setDays(addMissing(days, suggested));
      setMessage({
        ok: true,
        text: `Добавени са официалните празници за ${year} г. Проверете ги и запазете.`,
      });
    } catch (e) {
      setMessage({
        ok: false,
        text: calendarError('Официалните празници не са получени.', e),
      });
    }
  }

  async function save() {
    const missing = incomplete(days);
    if (missing) {
      setMessage({ ok: false, text: `Не е записано. ${missing}` });
      return;
    }
    setSaving(true);
    try {
      const body = days.map((d) => ({
        name: d.name,
        firstDay: d.firstDay,
        lastDay: d.lastDay || undefined,
      }));
      setDays(unwrap(await api.PUT('/api/non-teaching-days', { body })));
      setMessage({ ok: true, text: 'Неучебните дни са записани.' });
      onSaved?.();
    } catch (e) {
      setMessage({ ok: false, text: calendarError('Не е записано.', e) });
    } finally {
      setSaving(false);
    }
  }

  const ready = state === 'ready';

  return (
    <Stack spacing={1}>
      <Typography variant="h6" component="h2">
        Неучебни дни
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 640 }}>
        Празници и други дни без занятия. В тях не се планират задочни занятия и изпити и не влизат в календарните
        файлове.
      </Typography>
      {state === 'loading' && <LinearProgress aria-label="Зареждане на неучебните дни" />}
      {ready && days.length === 0 && (
        <Typography variant="body2">
          Няма въведени неучебни дни. Натиснете „Добави ден“ или добавете официалните празници за година.
        </Typography>
      )}
      {ready && days.length > 0 && (
        <TableContainer sx={{ maxWidth: '100%', minWidth: 0, overflowX: 'auto' }}>
          <Table size="small" sx={{ minWidth: 520 }}>
            <TableHead>
              <TableRow>
                <TableCell>Име</TableCell>
                <TableCell>От</TableCell>
                <TableCell>До (за период)</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {days.map((d, i) => (
                <TableRow key={i}>
                  <TableCell>
                    <TextField
                      size="small"
                      value={d.name}
                      sx={{ minWidth: 160 }}
                      onChange={(e) => change(i, { name: e.target.value })}
                      slotProps={{
                        htmlInput: { 'aria-label': `Име ${i + 1}` },
                      }}
                    />
                  </TableCell>
                  <TableCell>
                    <TextField
                      size="small"
                      type="date"
                      value={d.firstDay}
                      onChange={(e) => change(i, { firstDay: e.target.value })}
                      slotProps={{ htmlInput: { 'aria-label': `От ${i + 1}` } }}
                    />
                  </TableCell>
                  <TableCell>
                    <TextField
                      size="small"
                      type="date"
                      value={d.lastDay ?? ''}
                      onChange={(e) => change(i, { lastDay: e.target.value || undefined })}
                      slotProps={{ htmlInput: { 'aria-label': `До ${i + 1}` } }}
                    />
                  </TableCell>
                  <TableCell>
                    <IconButton
                      aria-label={`Премахни ${d.name}`}
                      onClick={() => setDays(days.filter((_, j) => j !== i))}
                    >
                      ×
                    </IconButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center' }}>
        <Button disabled={!ready} onClick={() => setDays([...days, { name: '', firstDay: '' }])}>
          Добави ден
        </Button>
        <TextField
          size="small"
          type="number"
          label="Година"
          value={year}
          onChange={(e) => setYear(e.target.value)}
          sx={{ width: 110 }}
        />
        <Button disabled={!ready} onClick={() => void suggest()}>
          Добави официалните празници
        </Button>
        <Button variant="contained" disabled={!ready || saving} onClick={() => void save()}>
          Запази неучебните дни
        </Button>
      </Box>
      {message && <Alert severity={message.ok ? 'success' : 'error'}>{message.text}</Alert>}
    </Stack>
  );
}
