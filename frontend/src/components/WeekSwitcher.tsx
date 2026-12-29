import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { FormControlLabel, IconButton, Paper, Skeleton, Stack, Switch, Typography } from '@mui/material';
import type { Term } from '../api/client';
import { weekLabel } from '../lib/teachingWeek';

interface Props {
  /** Undefined while the term loads: the switcher then holds its place with disabled controls (design D9.2). */
  term?: Pick<Term, 'termStartDate' | 'teachingWeeks'>;
  week?: number;
  /** The whole term is shown; the week is kept for the way back. */
  wholeTerm: boolean;
  onWeek: (week: number) => void;
  onWholeTerm: (wholeTerm: boolean) => void;
}

/**
 * Chooses the teaching week that the sheets show, or the whole term (F4, F6). The buttons stand before
 * the label, and the label has room for its longest text, so no control moves when the text changes.
 */
export function WeekSwitcher({ term, week, wholeTerm, onWeek, onWholeTerm }: Props) {
  const known = term !== undefined && week !== undefined;
  const label = () => {
    if (!known) return <Skeleton />;
    if (wholeTerm) return 'Всички седмици на семестъра';
    // A no-break space keeps the dot on the first line, so a phone breaks right before the dates.
    return weekLabel(term.termStartDate, week).replace(' ·', '\u00a0·');
  };
  return (
    <Paper component="section" aria-label="Учебна седмица" aria-busy={!known} sx={{ p: 2 }}>
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={{ xs: 1, md: 2 }}
        sx={{ alignItems: { md: 'center' } }}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <IconButton
            aria-label="Предишна седмица"
            disabled={!known || wholeTerm || week <= 1}
            onClick={() => known && onWeek(week - 1)}
          >
            <ChevronLeftIcon />
          </IconButton>
          <IconButton
            aria-label="Следваща седмица"
            disabled={!known || wholeTerm || week >= term.teachingWeeks}
            onClick={() => known && onWeek(week + 1)}
          >
            <ChevronRightIcon />
          </IconButton>
          {/* Read out after a click on ‹ or ›, because the focus stays on the button. On a phone always two
              lines high, and `balance` breaks before the dates and not inside them. */}
          <Typography
            component="div"
            aria-live="polite"
            sx={{ flexGrow: 1, minWidth: { md: '23em' }, minHeight: { xs: '3em', md: 0 }, textWrap: 'balance' }}
          >
            {label()}
          </Typography>
        </Stack>
        <FormControlLabel
          control={<Switch checked={wholeTerm} disabled={!known} onChange={(e) => onWholeTerm(e.target.checked)} />}
          label="Цял семестър"
        />
      </Stack>
    </Paper>
  );
}
