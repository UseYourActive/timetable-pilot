import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { FormControlLabel, IconButton, Paper, Stack, Switch, Typography } from '@mui/material';
import { weekLabel } from '../lib/teachingWeek';

interface Props {
  termStart: string;
  teachingWeeks: number;
  week: number;
  /** The whole term is shown; the week is kept for the way back. */
  wholeTerm: boolean;
  onWeek: (week: number) => void;
  onWholeTerm: (wholeTerm: boolean) => void;
}

/**
 * Chooses the teaching week that the sheets show, or the whole term (F4, F6). The buttons stand before
 * the label, so they stay under the pointer when the length of the label changes.
 */
export function WeekSwitcher({ termStart, teachingWeeks, week, wholeTerm, onWeek, onWholeTerm }: Props) {
  return (
    <Paper component="section" aria-label="Учебна седмица" sx={{ p: 2 }}>
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={{ xs: 1, md: 2 }}
        sx={{ alignItems: { md: 'center' } }}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <IconButton
            aria-label="Предишна седмица"
            disabled={wholeTerm || week <= 1}
            onClick={() => onWeek(week - 1)}
          >
            <ChevronLeftIcon />
          </IconButton>
          <IconButton
            aria-label="Следваща седмица"
            disabled={wholeTerm || week >= teachingWeeks}
            onClick={() => onWeek(week + 1)}
          >
            <ChevronRightIcon />
          </IconButton>
          {/* Read out after a click on ‹ or ›, because the focus stays on the button. */}
          <Typography aria-live="polite">
            {wholeTerm ? 'Всички седмици на семестъра' : weekLabel(termStart, week)}
          </Typography>
        </Stack>
        <FormControlLabel
          control={<Switch checked={wholeTerm} onChange={(e) => onWholeTerm(e.target.checked)} />}
          label="Цял семестър"
        />
      </Stack>
    </Paper>
  );
}
