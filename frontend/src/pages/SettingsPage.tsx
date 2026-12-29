import { Alert, Box, Button, CircularProgress, Paper, Stack, TextField, Typography } from '@mui/material';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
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

const UNREADABLE = `Датата не е разпозната. ${DATE_HINT}`;

/**
 * Settings: the first teaching day (used to place dated absences in teaching weeks) and the period of
 * part-time study (R9): classes Monday to Saturday from its start to its end date, never on a
 * non-teaching day of the academic calendar, which is edited in the card below (F6). The server always
 * has such a period, so all three dates are required. Under it the
 * planning rules with their configured level and weight, read-only (F3). One card per task (D4.1).
 */
export function SettingsPage() {
  const [settings, setSettings] = useState<Schemas['Settings']>();
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [loadError, setLoadError] = useState('');
  const [date, setDate] = useState('');
  const [partTimeStart, setPartTimeStart] = useState('');
  const [partTimeEnd, setPartTimeEnd] = useState('');
  /** The fields are read-only meanwhile: the answer fills them and would take what is typed. */
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();

  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const filled = useRef(false);
  const lastRequest = useRef(0);
  const retried = useRef(false);
  const retryButton = useRef<HTMLButtonElement>(null);
  const freeDays = useRef<HTMLParagraphElement>(null);

  /** Shows the stored dates in the fields. */
  const fill = useCallback((s: Schemas['Settings']) => {
    setDate(fieldDate(s.termStartDate));
    setPartTimeStart(fieldDate(s.partTimeStartDate));
    setPartTimeEnd(fieldDate(s.partTimeEndDate));
  }, []);

  /**
   * Reads the settings. Only the first answer fills the fields; a later one, after the non-teaching days
   * were saved, brings the new free days and leaves what is typed. The warning about outdated free days
   * stays until the answer is there. An answer that a newer request has overtaken is ignored.
   * The progress is shown by `load`, so the effect below resets no state: at first it is loading anyway.
   */
  const read = useCallback(() => {
    const request = ++lastRequest.current;
    api
      .GET('/api/settings')
      .then((r) => {
        if (request !== lastRequest.current) return;
        const s = unwrap(r);
        setSettings(s);
        setRefreshing(false);
        setRefreshError('');
        if (filled.current) return;
        filled.current = true;
        fill(s);
        setState('ready');
      })
      .catch((e: unknown) => {
        if (request !== lastRequest.current) return;
        setRefreshing(false);
        if (filled.current) {
          setRefreshError(describeError(e));
          return;
        }
        setLoadError(describeError(e));
        setState('failed');
      });
  }, [fill]);

  useEffect(read, [read]);

  /** Reads the settings again and shows the progress. */
  function load() {
    if (filled.current) setRefreshing(true);
    else setState('loading');
    read();
  }

  // The pressed retry button is disabled and then removed, which drops the keyboard focus. Give it back
  // to the button, or move it to the new free days, unless the user has gone on to another field.
  useEffect(() => {
    if (refreshing || !retried.current) return;
    retried.current = false;
    if (document.activeElement === document.body) (retryButton.current ?? freeDays.current)?.focus();
  }, [refreshing]);

  function retryRefresh() {
    retried.current = true;
    load();
  }

  const termStart = parseDate(date);
  const start = parseDate(partTimeStart);
  const end = parseDate(partTimeEnd);
  const errors = {
    term: !date.trim() ? 'Въведете първия учебен ден.' : !termStart ? UNREADABLE : undefined,
    start: !partTimeStart.trim() ? 'Въведете началото на задочния период.' : !start ? UNREADABLE : undefined,
    end: !partTimeEnd.trim()
      ? 'Въведете края на задочния период.'
      : !end
        ? UNREADABLE
        : start && end < start
          ? 'Краят е преди началото. Въведете по-късна дата.'
          : undefined,
  };
  const valid = !errors.term && !errors.start && !errors.end;

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (!valid || !termStart || !start || !end) return;
    setMessage(undefined);
    setSaving(true);
    try {
      const s = unwrap(
        await api.PUT('/api/settings', {
          body: { termStartDate: termStart, partTimeStartDate: start, partTimeEndDate: end },
        }),
      );
      setSettings(s);
      fill(s);
      setRefreshError('');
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
        {refreshing && !refreshError && <CardProgress label="Обновяване на свободните дни" />}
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
            slotProps={{ input: { readOnly: saving } }}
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
              slotProps={{ input: { readOnly: saving } }}
              onChange={(e) => setPartTimeStart(e.target.value)}
              error={state === 'ready' && !!errors.start}
              helperText={(state === 'ready' && errors.start) || 'ДД.ММ.ГГГГ'}
              fullWidth
            />
            <TextField
              label="до"
              value={partTimeEnd}
              disabled={state !== 'ready'}
              slotProps={{ input: { readOnly: saving } }}
              onChange={(e) => setPartTimeEnd(e.target.value)}
              error={state === 'ready' && !!errors.end}
              helperText={(state === 'ready' && errors.end) || 'ДД.ММ.ГГГГ'}
              fullWidth
            />
          </Stack>
          <Typography ref={freeDays} tabIndex={-1} variant="body2" color="text.secondary">
            Занятия понеделник–събота; неделите и неучебните дни са свободни{holidays}.
          </Typography>
          {refreshError && (
            <Alert
              severity="warning"
              action={
                <Button
                  ref={retryButton}
                  color="inherit"
                  disabled={refreshing}
                  startIcon={
                    refreshing ? (
                      <CircularProgress size={16} color="inherit" aria-label="Обновяване на свободните дни" />
                    ) : undefined
                  }
                  onClick={retryRefresh}
                >
                  Опитай отново
                </Button>
              }
            >
              Свободните дни в задочния период не са обновени. {refreshError}
            </Alert>
          )}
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
