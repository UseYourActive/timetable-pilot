import {
  Alert,
  Box,
  Button,
  CircularProgress,
  IconButton,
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
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, ApiError, unwrap, type Schemas } from '../api/client';
import { describeError, withRequestNumber } from '../lib/errors';
import { formatDate, parseDate, withReadableDates } from '../lib/format';
import { CardProgress } from './CardProgress';

type Day = Schemas['NonTeachingDay'];

/** One row as the user edits it: the dates as typed, ДД.ММ.ГГГГ (design D7.4). */
export type Row = { name: string; from: string; to: string };

/** "25.12.2026" for an ISO date in a field, or empty. */
function fieldDate(iso?: string): string {
  return iso ? formatDate(iso).replace(' г.', '') : '';
}

export function toRow(day: Day): Row {
  return { name: day.name, from: fieldDate(day.firstDay), to: fieldDate(day.lastDay) };
}

/**
 * The days to save from the rows as typed, or the reason they cannot be saved: a row without a name or
 * first day, or a date that is not a day in the form ДД.ММ.ГГГГ.
 */
export function toDays(rows: Row[]): { days: Day[] } | { error: string } {
  const days: Day[] = [];
  for (const [i, r] of rows.entries()) {
    const firstDay = r.from.trim() ? parseDate(r.from.trim()) : '';
    const lastDay = r.to.trim() ? parseDate(r.to.trim()) : undefined;
    if (firstDay === undefined || (r.to.trim() && lastDay === undefined)) {
      return { error: `Ред ${i + 1} има дата, която не е във вида ДД.ММ.ГГГГ, например 25.12.2026.` };
    }
    days.push({ name: r.name, firstDay, lastDay });
  }
  const missing = incomplete(days);
  return missing ? { error: missing } : { days };
}

const DATE_ERROR = 'Датата не е разпозната. Въведете я като 25.12.2026.';

/** What is wrong with each field of a row and how to fix it (design D7.3); empty when the row can be saved. */
export function rowErrors(row: Row): Partial<Row> {
  const from = parseDate(row.from.trim());
  const to = parseDate(row.to.trim());
  const errors: Partial<Row> = {};
  if (!row.name.trim()) errors.name = 'Въведете име.';
  if (!row.from.trim()) errors.from = 'Въведете начална дата.';
  else if (!from) errors.from = DATE_ERROR;
  if (row.to.trim() && !to) errors.to = DATE_ERROR;
  else if (from && to && to < from) errors.to = 'Краят е преди началото. Въведете по-късна дата.';
  return errors;
}

/** The suggested days that are not in the list yet (compared by first day), added to it, sorted. */
export function addMissing(days: Day[], suggested: Day[]): Day[] {
  const taken = new Set(days.map((d) => d.firstDay));
  return [...days, ...suggested.filter((d) => !taken.has(d.firstDay))].sort((a, b) =>
    a.firstDay.localeCompare(b.firstDay),
  );
}

/** Rows sort by their first day; a row whose day cannot be read goes last. */
function sortKey(row: Row): string {
  return parseDate(row.from.trim()) ?? '9999';
}

/**
 * A Bulgarian sentence for a failed call. The calendar's own refusals (400 with a detail, such as an
 * overlap) are in Bulgarian and shown as they are; everything else gets the sentence of its status.
 */
export function calendarError(action: string, e: unknown): string {
  if (e instanceof ApiError && e.status === 400 && !/^HTTP \d+$/.test(e.message)) {
    return withRequestNumber(`${action} ${withReadableDates(e.message)}`, e);
  }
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
  const [days, setDays] = useState<Row[]>([]);
  // A save replaces the whole list, so nothing can be saved before the stored list has loaded.
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear() + 1));
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();

  /** Only reads the list, so the effect below resets no state: at first it is loading anyway. */
  const read = useCallback(() => {
    api
      .GET('/api/non-teaching-days')
      .then((r) => {
        setDays(unwrap(r).map(toRow));
        setState('ready');
      })
      .catch((e: unknown) => {
        setState('failed');
        setLoadError(calendarError('Неучебните дни не са заредени.', e));
      });
  }, []);

  useEffect(read, [read]);

  function retry() {
    setState('loading');
    read();
  }

  const ready = state === 'ready';
  const errors = useMemo(() => days.map(rowErrors), [days]);
  const valid = errors.every((e) => Object.keys(e).length === 0);
  const yearValid = /^(19|2\d)\d\d$/.test(year.trim());

  function change(index: number, patch: Partial<Row>) {
    setDays(days.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  }

  async function suggest() {
    if (!ready || !yearValid || suggesting) return;
    setSuggesting(true);
    setMessage(undefined);
    try {
      const suggested = unwrap(
        await api.GET('/api/non-teaching-days/public-holidays', {
          params: { query: { year: Number(year) } },
        }),
      );
      // Rows whose first day is typed wrongly stay as they are; the suggestion compares by the parsed day.
      const taken = new Set(days.map((d) => parseDate(d.from.trim())).filter((d) => d !== undefined));
      const added = addMissing([], suggested).filter((d) => !taken.has(d.firstDay));
      setDays((current) =>
        [...current, ...added.map(toRow)].sort((a, b) => sortKey(a).localeCompare(sortKey(b))),
      );
      setMessage({
        ok: true,
        text: `Добавени са официалните празници за ${year} г. Проверете ги и запазете.`,
      });
    } catch (e) {
      setMessage({
        ok: false,
        text: calendarError('Официалните празници не са получени.', e),
      });
    } finally {
      setSuggesting(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!ready || !valid || saving) return;
    const checked = toDays(days);
    if ('error' in checked) {
      setMessage({ ok: false, text: `Не е записано. ${checked.error}` });
      return;
    }
    setMessage(undefined);
    setSaving(true);
    try {
      const body = checked.days;
      const stored = unwrap(await api.PUT('/api/non-teaching-days', { body })).map(toRow);
      // What was typed while the answer was on its way stays.
      setDays((current) => (current === days ? stored : current));
      setMessage({ ok: true, text: 'Неучебните дни са записани.' });
      onSaved?.();
    } catch (e) {
      setMessage({ ok: false, text: calendarError('Не е записано.', e) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Stack component="form" noValidate spacing={2} onSubmit={(e) => void save(e)}>
      <Typography variant="h6" component="h2">
        Неучебни дни
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 640 }}>
        Празници и други дни без занятия. В тях не се планират задочни занятия и изпити и не влизат в календарните
        файлове.
      </Typography>
      {state === 'loading' && <CardProgress label="Зареждане на неучебните дни" />}
      {state === 'failed' && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" onClick={retry}>
              Опитай отново
            </Button>
          }
        >
          {loadError}
        </Alert>
      )}
      {ready && days.length === 0 && (
        <Alert severity="info">
          Няма въведени неучебни дни. Натиснете „Добави ден“ или добавете официалните празници за година.
        </Alert>
      )}
      {/* design D7.1 exception: the head of the column is the visible label and this sentence the hint of every
          date field; repeated in each of some thirty rows they would double the height of the table.
          design D5.3 exception: every row is shown, because the whole list is checked and saved at once. */}
      {ready && days.length > 0 && (
        <Typography id="non-teaching-date-hint" variant="body2" color="text.secondary">
          Датите се въвеждат във вида ДД.ММ.ГГГГ, например 25.12.2026; „До“ е само за период от няколко дни.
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
                <TableRow key={i} sx={{ '& > td': { verticalAlign: 'top' } }}>
                  <TableCell>
                    <TextField
                      size="small"
                      value={d.name}
                      sx={{ width: { xs: 160, md: 360 } }}
                      error={!!errors[i].name}
                      helperText={errors[i].name}
                      onChange={(e) => change(i, { name: e.target.value })}
                      slotProps={{
                        htmlInput: { 'aria-label': `Име ${i + 1}` },
                      }}
                    />
                  </TableCell>
                  <TableCell>
                    <TextField
                      size="small"
                      value={d.from}
                      sx={{ width: { xs: 140, md: 200 } }}
                      error={!!errors[i].from}
                      helperText={errors[i].from}
                      onChange={(e) => change(i, { from: e.target.value })}
                      slotProps={{
                        htmlInput: {
                          'aria-label': `От ${i + 1}`,
                          // With an error MUI points to the helper text; undefined here would remove that.
                          ...(errors[i].from ? {} : { 'aria-describedby': 'non-teaching-date-hint' }),
                        },
                      }}
                    />
                  </TableCell>
                  <TableCell>
                    <TextField
                      size="small"
                      value={d.to}
                      sx={{ width: { xs: 140, md: 200 } }}
                      error={!!errors[i].to}
                      helperText={errors[i].to}
                      onChange={(e) => change(i, { to: e.target.value })}
                      slotProps={{
                        htmlInput: {
                          'aria-label': `До ${i + 1}`,
                          // With an error MUI points to the helper text; undefined here would remove that.
                          ...(errors[i].to ? {} : { 'aria-describedby': 'non-teaching-date-hint' }),
                        },
                      }}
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
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'flex-start' }}>
        <Button disabled={!ready} onClick={() => setDays([...days, { name: '', from: '', to: '' }])}>
          Добави ден
        </Button>
        <TextField
          size="small"
          type="number"
          label="Година"
          value={year}
          onChange={(e) => setYear(e.target.value)}
          // Enter here asks for the holidays of the year; in a row of the table it saves (D7.2).
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            void suggest();
          }}
          error={!yearValid}
          helperText={yearValid ? undefined : 'От 1900 до 2999.'}
          sx={{ width: 140 }}
        />
        <Button
          disabled={!ready || !yearValid || suggesting}
          startIcon={suggesting ? <CircularProgress size={16} color="inherit" aria-label="Зареждане на празниците" /> : undefined}
          onClick={() => void suggest()}
        >
          Добави официалните празници
        </Button>
        <Button
          type="submit"
          variant="contained"
          disabled={!ready || !valid || saving}
          startIcon={saving ? <CircularProgress size={16} color="inherit" aria-label="Записване" /> : undefined}
        >
          Запази неучебните дни
        </Button>
      </Box>
      {message && <Alert severity={message.ok ? 'success' : 'error'}>{message.text}</Alert>}
    </Stack>
  );
}
