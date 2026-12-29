import { Box, Chip, Stack, Typography } from '@mui/material';
import { KIND_LABEL, type ScheduledExam } from '../lib/exams';

interface Props {
  exam: ScheduledExam;
  /** In the schedule of all groups: also the groups, the length and the number of students. */
  detailed?: boolean;
}

/** One exam in a list by date: start, discipline with the chip of its kind, people and room. */
export function ExamRow({ exam, detailed = false }: Props) {
  const examiners = exam.examiners.join(', ');
  const room = exam.room ? `зала ${exam.room}` : 'без зала';
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 0.5, sm: 2 }} sx={{ py: 1 }}>
      <Typography sx={{ minWidth: 64, fontWeight: 'bold' }}>{exam.start ?? '—'}</Typography>
      <Box sx={{ flexGrow: 1 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
          <Typography>{exam.discipline}</Typography>
          <Chip
            size="small"
            color={exam.kind === 'RESIT' ? 'warning' : 'primary'}
            variant={exam.kind === 'RESIT' ? 'filled' : 'outlined'}
            label={KIND_LABEL[exam.kind]}
          />
        </Stack>
        <Typography variant="body2" color="text.secondary">
          {detailed ? `${exam.groups.join(', ')} · ${examiners}` : examiners}
        </Typography>
      </Box>
      <Typography variant="body2">
        {detailed ? `${room} · ${exam.durationHours} ч. · ${exam.students} студ.` : room}
      </Typography>
    </Stack>
  );
}
