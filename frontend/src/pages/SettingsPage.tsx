import { Alert, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { api, unwrap, type Schemas } from '../api/client';
import { parseHolidays } from '../lib/format';

/**
 * Settings: the first teaching day (used to place dated absences in teaching weeks) and the period of
 * part-time study (R9): classes Monday to Saturday from its start to its end date, never on a holiday.
 */
export function SettingsPage() {
  const [settings, setSettings] = useState<Schemas['Settings']>();
  const [date, setDate] = useState('');
  const [partTimeStart, setPartTimeStart] = useState('');
  const [partTimeEnd, setPartTimeEnd] = useState('');
  const [holidays, setHolidays] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();

  useEffect(() => {
    void api.GET('/api/settings').then((r) => {
      const s = unwrap(r);
      setSettings(s);
      setDate(s.termStartDate);
      setPartTimeStart(s.partTimeStartDate ?? '');
      setPartTimeEnd(s.partTimeEndDate ?? '');
      setHolidays((s.partTimeHolidays ?? []).join(', '));
    });
  }, []);

  async function save() {
    if (Boolean(partTimeStart) !== Boolean(partTimeEnd)) {
      setMessage({ ok: false, text: 'Въведете и двете дати на задочния период („от“ и „до“).' });
      return;
    }
    const parsed = parseHolidays(holidays);
    if (parsed.invalid.length > 0) {
      setMessage({
        ok: false,
        text: `Невалидна дата на празник: ${parsed.invalid.join(', ')}. Използвайте ГГГГ-ММ-ДД или ДД.ММ.ГГГГ.`,
      });
      return;
    }
    try {
      const partTime =
        partTimeStart && partTimeEnd
          ? {
              partTimeStartDate: partTimeStart,
              partTimeEndDate: partTimeEnd,
              partTimeHolidays: parsed.dates,
            }
          : {};
      const s = unwrap(await api.PUT('/api/settings', { body: { termStartDate: date, ...partTime } }));
      setSettings(s);
      setMessage({ ok: true, text: 'Записано.' });
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  }

  return (
    <Paper sx={{ p: 2, maxWidth: 640 }}>
      <Typography variant="h6" gutterBottom>
        Настройки
      </Typography>
      <Stack spacing={2}>
        <TextField
          type="date"
          label="Първи учебен ден на семестъра"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          helperText={
            'Седмица 1 е седмицата (понеделник–неделя), в която е този ден. Използва се за заместванията' +
            (settings?.termStartDefault ? ` (по подразбиране ${settings.termStartDefault}).` : '.')
          }
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <Stack direction="row" spacing={2}>
          <TextField
            type="date"
            label="Задочно обучение: от"
            value={partTimeStart}
            onChange={(e) => setPartTimeStart(e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            type="date"
            label="до"
            value={partTimeEnd}
            onChange={(e) => setPartTimeEnd(e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
          />
        </Stack>
        <TextField
          label="Празници в задочния период"
          value={holidays}
          onChange={(e) => setHolidays(e.target.value)}
          helperText="Дати ГГГГ-ММ-ДД или ДД.ММ.ГГГГ, разделени със запетая. Неделите са винаги свободни; занятия понеделник–събота."
        />
        <Button variant="contained" onClick={() => void save()} disabled={!date} sx={{ alignSelf: 'flex-start' }}>
          Запази
        </Button>
        {message && <Alert severity={message.ok ? 'success' : 'error'}>{message.text}</Alert>}
      </Stack>
    </Paper>
  );
}
