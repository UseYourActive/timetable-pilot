import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { Accordion, AccordionDetails, AccordionSummary, Alert, Chip, Stack, Typography } from '@mui/material';
import type { ConstraintViolation } from '../api/client';
import { withReadableDates } from '../lib/format';

/** The score explained: broken rules, hard ones first, then the wishes that are met (E12), with examples. */
export function ViolationsList({ violations }: { violations: ConstraintViolation[] }) {
  const hard = violations.filter((v) => v.hard);
  const broken = violations.some((v) => !v.reward);
  return (
    <Stack spacing={1}>
      {!broken ? (
        <Alert severity="success">Няма нарушени правила.</Alert>
      ) : hard.length === 0 ? (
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
              {v.reward ? (
                <Chip size="small" color="success" label="спазено желание" />
              ) : (
                <Chip size="small" color={v.hard ? 'error' : 'default'} label={v.hard ? 'твърдо' : 'меко'} />
              )}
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
