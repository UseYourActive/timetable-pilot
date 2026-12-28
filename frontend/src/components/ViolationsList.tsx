import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { Accordion, AccordionDetails, AccordionSummary, Alert, Chip, Stack, Typography } from '@mui/material';
import type { ConstraintViolation } from '../api/client';
import { withReadableDates } from '../lib/format';

/** The score explained: one entry per broken rule, hard ones first, with examples. */
export function ViolationsList({ violations }: { violations: ConstraintViolation[] }) {
  const hard = violations.filter((v) => v.hard);
  if (violations.length === 0) {
    return <Alert severity="success">Няма нарушени правила.</Alert>;
  }
  return (
    <Stack spacing={1}>
      {hard.length === 0 ? (
        <Alert severity="success">Всички задължителни правила са спазени.</Alert>
      ) : (
        <Alert severity="warning">
          Нарушени твърди правила: {hard.map((v) => `${v.rule} ${v.constraint} (${v.matches})`).join('; ')}
        </Alert>
      )}
      {violations.map((v) => (
        <Accordion key={`${v.rule}-${v.constraint}`} disableGutters>
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Chip size="small" color={v.hard ? 'error' : 'default'} label={v.hard ? 'твърдо' : 'меко'} />
              <Chip size="small" variant="outlined" label={v.rule} />
              <Typography>
                {v.constraint} — {v.matches} пъти, {v.score}
              </Typography>
            </Stack>
          </AccordionSummary>
          <AccordionDetails>
            {v.causes?.map((cause, i) => (
              <Alert key={`cause-${i}`} severity="info" sx={{ mb: 1 }}>
                {withReadableDates(cause)}
              </Alert>
            ))}
            <ul style={{ margin: 0 }}>
              {v.examples.map((example, i) => (
                <li key={i}>
                  <Typography variant="body2">{withReadableDates(example)}</Typography>
                </li>
              ))}
            </ul>
          </AccordionDetails>
        </Accordion>
      ))}
    </Stack>
  );
}
