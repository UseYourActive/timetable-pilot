import { Alert, Box, Button, CircularProgress, Paper, Stack, TextField, Typography } from '@mui/material';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, unwrap, type Schemas } from '../api/client';
import { CardProgress } from '../components/CardProgress';
import { ConstraintsTable } from '../components/ConstraintsTable';
import { NonTeachingDays } from '../components/NonTeachingDays';
import { describeError } from '../lib/errors';
import { formatDate, parseDate } from '../lib/format';

/** "14.09.2026" for an ISO date in a field the user edits (D7.4), or empty. */
function fieldDate(iso?: string): string {
  return iso ? formatDate(iso).replace(' г.', '') : '';
}

const DATE_HINT = 'Във вида ДД.ММ.ГГГГ, например 14.09.2026.';

/**
 * Settings: the first teaching day (used to place dated absences in teaching weeks) and the period of
 * part-time study (R9): classes Monday to Saturday from its start to its end date, never on a
 * non-teaching day of the academic calendar, which is edited in the card below (F6). Under it the
 * planning rules with their configured level and weight, read-only (F3). One card per task (D4.1).
 */
export function SettingsPage() {
  const [settings, setSettings] = useState<Schemas['Settings']>();
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [loadError, setLoadError] = useState('');
  const [date, setDate] = useState('');
  const [partTimeStart, setPartTimeStart] = useState('');
  const [partTimeEnd, setPartTimeEnd] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();

  const load = useCallback(() => {
    setState((current) => (current === 'ready' ? current : 'loading'));
    api
      .GET('/api/settings')
      .then((r) => {
        const s = unwrap(r);
        setSettings(s);
        setDate(fieldDate(s.termStartDate));
        setPartTimeStart(fieldDate(s.partTimeStartDate));
        setPartTimeEnd(fieldDate(s.partTimeEndDate));
        setState('ready');
      })
      .catch((e: unknown) => {
        setLoadError(describeError(e));
        setState('failed');
      });
  }, []);

  useEffect(load, [load]);

  const termStart = parseDate(date);
  const start = partTimeStart.trim() ? parseDate(partTimeStart) : undefined;
  const end = partTimeEnd.trim() ? parseDate(partTimeEnd) : undefined;
  const errors = {
    term: !date.trim() ? 'Въведете първия учебен ден.' : !termStart ? `Датата не е разпозната. ${DATE_HINT}` : undefined,
    start: partTimeStart.trim() && !start ? `Датата не е разпозната. ${DATE_HINT}` : undefined,
    end:
      partTimeEnd.trim() && !end
        ? `Датата не е разпозната. ${DATE_HINT}`
        : Boolean(partTimeStart.trim()) !== Boolean(partTimeEnd.trim())
          ? 'Въведете и двете дати на задочния период („от“ и „до“) или изтрийте и двете.'
          : start && end && end < start
            ? 'Краят е преди началото. Въведете по-късна дата.'
            : undefined,
  };
  const valid = !errors.term && !errors.start && !errors.end;

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (!valid || !termStart) return;
    setMessage(undefined);
    setSaving(true);
    try {
      const partTime = start && end ? { partTimeStartDate: start, partTimeEndDate: end } : {};
      const s = unwrap(
        await api.PUT('/api/settings', {
          body: { termStartDate: termStart, ...partTime },
        }),
      );
      setSettings(s);
      setMessage({ ok: true, text: 'Записано.' });
    } catch (err) {
      setMessage({ ok: false, text: `Не е записано. ${describeError(err)}` });
    } finally {
      setSaving(false);
    }
  }

  const holidays = settings?.partTimeHolidays?.length
    ? ` (в задочния период: ${settings.partTimeHolidays.map(formatDate).join(', ')})`
    : '';

  return (
    <Stack spacing={3}>
      <Paper sx={{ p: 2, position: 'relative' }}>
        {state === 'loading' && <CardProgress label="Зареждане на настройките" />}
        <Typography variant="h6" gutterBottom>
          Настройки на семестъра
        </Typography>
        {state === 'failed' && (
          <Alert
            severity="error"
            sx={{ mb: 2 }}
            action={
              <Button color="inherit" onClick={load}>
                Опитай отново
              </Button>
            }
          >
            Настройките не могат да бъдат заредени. {loadError}
          </Alert>
        )}
        <Stack component="form" noValidate spacing={2} sx={{ maxWidth: 640 }} onSubmit={(e) => void save(e)}>
          <TextField
            label="Първи учебен ден на семестъра"
            value={date}
            disabled={state !== 'ready'}
            onChange={(e) => setDate(e.target.value)}
            error={state === 'ready' && !!errors.term}
            helperText={
              (state === 'ready' && errors.term) ||
              'Седмица 1 е седмицата (понеделник–неделя), в която е този ден. Използва се за заместванията' +
                (settings?.termStartDefault ? ` (по подразбиране ${formatDate(settings.termStartDefault)}).` : '.')
            }
          />
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
            <TextField
              label="Задочно обучение: от"
              value={partTimeStart}
              disabled={state !== 'ready'}
              onChange={(e) => setPartTimeStart(e.target.value)}
              error={!!errors.start}
              helperText={errors.start ?? 'ДД.ММ.ГГГГ'}
              fullWidth
            />
            <TextField
              label="до"
              value={partTimeEnd}
              disabled={state !== 'ready'}
              onChange={(e) => setPartTimeEnd(e.target.value)}
              error={!!errors.end}
              helperText={errors.end ?? 'ДД.ММ.ГГГГ'}
              fullWidth
            />
          </Stack>
          <Typography variant="body2" color="text.secondary">
            Занятия понеделник–събота; неделите и неучебните дни са свободни{holidays}.
          </Typography>
          <Box>
            <Button
              type="submit"
              variant="contained"
              disabled={state !== 'ready' || !valid || saving}
              startIcon={saving ? <CircularProgress size={16} color="inherit" aria-label="Записване" /> : undefined}
            >
              Запази
            </Button>
          </Box>
          {message && <Alert severity={message.ok ? 'success' : 'error'}>{message.text}</Alert>}
        </Stack>
      </Paper>
      <Paper sx={{ p: 2, position: 'relative' }}>
        <NonTeachingDays onSaved={load} />
      </Paper>
      <Paper sx={{ p: 2, position: 'relative' }}>
        <ConstraintsTable />
      </Paper>
    </Stack>
  );
}
