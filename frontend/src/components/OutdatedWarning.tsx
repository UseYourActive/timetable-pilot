import { Alert, type AlertProps } from '@mui/material';

/**
 * Stands above timetables that are still shown although the last refresh failed, so a run that goes on
 * can be told from a lost connection (#570). `reason` is the sentence of `describeError`;
 * the page sets the margin that fits its neighbours.
 */
export function OutdatedWarning({ reason, sx }: { reason: string; sx?: AlertProps['sx'] }) {
  return (
    <Alert severity="warning" sx={sx}>
      Състоянието не може да бъде обновено; показано е последното известно. {reason}
    </Alert>
  );
}
