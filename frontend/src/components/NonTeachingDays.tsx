import {
  Alert,
  Button,
  IconButton,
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
import { api, unwrap, type Schemas } from '../api/client';

type Day = Schemas['NonTeachingDay'];

/** The suggested days that are not in the list yet (compared by first day), added to it, sorted. */
export function addMissing(days: Day[], suggested: Day[]): Day[] {
  const taken = new Set(days.map((d) => d.firstDay));
  return [...days, ...suggested.filter((d) => !taken.has(d.firstDay))].sort((a, b) =>
    a.firstDay.localeCompare(b.firstDay),
  );
}

/**
 * The academic calendar (F6): holidays and other non-teaching days, as single days or ranges. Nothing
 * dated (part-time classes, exams, calendar files) is planned or exported on them. Staff can add the
 * Bulgarian public holidays of a year, check them and save the whole list.
 */
export function NonTeachingDays({ onSaved }: { onSaved?: () => void }) {
  const [days, setDays] = useState<Day[]>([]);
  const [year, setYear] = useState(String(new Date().getFullYear() + 1));
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();

  useEffect(() => {
    api
      .GET('/api/non-teaching-days')
      .then((r) => setDays(unwrap(r)))
      .catch((e: unknown) => setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) }));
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
        text: e instanceof Error ? e.message : String(e),
      });
    }
  }

  async function save() {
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
      setMessage({
        ok: false,
        text: e instanceof Error ? e.message : String(e),
      });
    }
  }

  return (
    <Stack spacing={1}>
      <Typography variant="subtitle1">Неучебни дни</Typography>
      <Typography variant="body2" color="text.secondary">
        Празници и други дни без занятия. В тях не се планират задочни занятия и изпити и не влизат в календарните
        файлове.
      </Typography>
      <Table size="small">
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
                  onChange={(e) => change(i, { name: e.target.value })}
                  slotProps={{ htmlInput: { 'aria-label': `Име ${i + 1}` } }}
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
                <IconButton aria-label={`Премахни ${d.name}`} onClick={() => setDays(days.filter((_, j) => j !== i))}>
                  ×
                </IconButton>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
        <Button onClick={() => setDays([...days, { name: '', firstDay: '' }])}>Добави ден</Button>
        <TextField
          size="small"
          type="number"
          label="Година"
          value={year}
          onChange={(e) => setYear(e.target.value)}
          sx={{ width: 110 }}
        />
        <Button onClick={() => void suggest()}>Добави официалните празници</Button>
        <Button variant="contained" onClick={() => void save()}>
          Запази неучебните дни
        </Button>
      </Stack>
      {message && <Alert severity={message.ok ? 'success' : 'error'}>{message.text}</Alert>}
    </Stack>
  );
}
