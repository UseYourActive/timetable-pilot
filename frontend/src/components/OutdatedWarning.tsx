import { Alert } from '@mui/material';

/**
 * Stands above timetables that are still shown although the last refresh failed, so a run that goes on
 * can be told from a lost connection (#570). `reason` is the sentence of `describeError`.
 */
export function OutdatedWarning({ reason }: { reason: string }) {
  return (
    <Alert severity="warning" sx={{ my: 2 }}>
      Състоянието не може да бъде обновено; показано е последното известно. {reason}
    </Alert>
  );
}
