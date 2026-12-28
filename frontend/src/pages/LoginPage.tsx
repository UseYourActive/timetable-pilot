import { Alert, Button, CircularProgress, Paper, Stack, TextField, Typography } from '@mui/material';
import { useState, type FormEvent } from 'react';
import { LoginError, login } from '../auth/session';

interface Props {
  /** The session ran out: say so above the form. */
  expired?: boolean;
  /** Logged in: go back to where the user was going. */
  onLoggedIn: () => void;
  /** Leave without login, to the published timetables. */
  onCancel: () => void;
}

/** Login of the staff (F14). Visitors do not need it: published timetables are open. */
export function LoginPage({ expired, onLoggedIn, onCancel }: Props) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await login(username.trim(), password);
      onLoggedIn();
    } catch (e) {
      setError(e instanceof LoginError ? e.message : 'Входът не успя. Опитайте отново.');
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Paper sx={{ p: 2, maxWidth: 420, mx: 'auto' }}>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <Stack spacing={2}>
          <Typography variant="h5" component="h1">
            Вход за служители
          </Typography>
          {expired && <Alert severity="warning">Сесията изтече. Влезте отново, за да продължите.</Alert>}
          <TextField
            label="Потребителско име"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoFocus
            required
          />
          <TextField
            label="Парола"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
          <Button
            type="submit"
            variant="contained"
            disabled={busy || !username.trim() || !password}
            startIcon={busy ? <CircularProgress size={16} color="inherit" aria-label="Изпълнява се" /> : undefined}
          >
            {busy ? 'Влизане…' : 'Вход'}
          </Button>
          {error && <Alert severity="error">{error}</Alert>}
          <Button onClick={onCancel}>Към публикуваните разписи</Button>
        </Stack>
      </form>
    </Paper>
  );
}
