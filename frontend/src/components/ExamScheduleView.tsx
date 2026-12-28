import { Alert, Autocomplete, Box, Chip, Divider, Stack, TextField, Typography } from '@mui/material';
import { useMemo, useState } from 'react';
import { byDate, dateLabel, filterExams, filterOptions, KIND_LABEL, type ScheduledExam } from '../lib/exams';
import { useShowMore } from './ShowMore';

interface Props {
  exams: ScheduledExam[];
}

/**
 * The exam schedule as a list by date (a day has few exams, so a list reads better than a grid, also
 * on a phone; design D5.1 exception), filtered per group and per teacher. Regular and resit exams carry their own chip.
 */
export function ExamScheduleView({ exams }: Props) {
  const [group, setGroup] = useState<string | null>(null);
  const [teacher, setTeacher] = useState<string | null>(null);
  const options = useMemo(() => filterOptions(exams), [exams]);
  const days = useMemo(
    () => byDate(filterExams(exams, { group: group ?? undefined, teacher: teacher ?? undefined })),
    [exams, group, teacher],
  );

  const { visible, more } = useShowMore(
    days.reduce((n, d) => n + d.exams.length, 0),
    `${group}|${teacher}`,
  );
  // The first exams by date, whole days first; the last day shown may be cut (D5.3).
  const shown = useMemo(() => {
    const result: typeof days = [];
    let left = visible;
    for (const day of days) {
      const part = day.exams.slice(0, Math.max(0, left));
      left -= part.length;
      if (part.length > 0) result.push({ ...day, exams: part });
    }
    return result;
  }, [days, visible]);

  if (exams.length === 0) {
    return <Alert severity="info">В този график няма изпити. Изберете друг график от списъка.</Alert>;
  }

  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
        <Autocomplete
          options={options.groups}
          value={group}
          onChange={(_, value) => setGroup(value)}
          renderInput={(params) => <TextField {...params} label="Група" />}
          sx={{ minWidth: 280 }}
        />
        <Autocomplete
          options={options.teachers}
          value={teacher}
          onChange={(_, value) => setTeacher(value)}
          renderInput={(params) => <TextField {...params} label="Преподавател" />}
          sx={{ minWidth: 280 }}
        />
      </Stack>
      {days.length === 0 && <Alert severity="info">Няма изпити за избраната група и преподавател. Махнете някой от двата филтъра.</Alert>}
      {shown.map((day) => (
        // A day is a section with a heading and a line, not a card inside the card of the page (D4.1, nested-cards).
        <Box key={day.date ?? 'unplaced'} component="section" aria-label={day.date ? dateLabel(day.date) : 'Неразпределени'}>
          <Box sx={{ py: 1 }}>
            <Typography variant="subtitle1" component="h3">
              {day.date ? dateLabel(day.date) : 'Неразпределени изпити'}
            </Typography>
          </Box>
          <Divider />
          <Stack divider={<Divider />}>
            {day.exams.map((exam) => (
              <Stack
                key={exam.id}
                direction={{ xs: 'column', sm: 'row' }}
                spacing={{ xs: 0.5, sm: 2 }}
                sx={{ py: 1 }}
              >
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
                    {exam.groups.join(', ')} · {exam.examiners.join(', ')}
                  </Typography>
                </Box>
                <Typography variant="body2">
                  {exam.room ? `зала ${exam.room}` : 'без зала'} · {exam.durationHours} ч. · {exam.students} студ.
                </Typography>
              </Stack>
            ))}
          </Stack>
        </Box>
      ))}
      {more}
    </Stack>
  );
}
