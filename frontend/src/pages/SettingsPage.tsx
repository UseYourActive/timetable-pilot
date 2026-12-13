import { Alert, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { api, unwrap, type Schemas } from '../api/client';

/** Settings: the first teaching day (used to place dated absences in teaching weeks). */
export function SettingsPage() {
  const [settings, setSettings] = useState<Schemas['Settings']>();
  const [date, setDate] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();

  useEffect(() => {
    void api.GET('/api/settings').then((r) => {
      const s = unwrap(r);
      setSettings(s);
      setDate(s.termStartDate);
    });
  }, []);

  async function save() {
    try {
      const s = unwrap(await api.PUT('/api/settings', { body: { termStartDate: date } }));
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
        <Button variant="contained" onClick={() => void save()} disabled={!date} sx={{ alignSelf: 'flex-start' }}>
          Запази
        </Button>
        {message && <Alert severity={message.ok ? 'success' : 'error'}>{message.text}</Alert>}
      </Stack>
    </Paper>
  );
}
