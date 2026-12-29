import { Alert, Box, Divider, Stack, Typography } from '@mui/material';
import { useMemo } from 'react';
import type { CalendarLink, StudentExam } from '../api/client';
import { byDate, dateLabel } from '../lib/exams';
import { CalendarLinkPanel } from './CalendarLinkPanel';
import { ExamRow } from './ExamRow';

interface Props {
  exams: StudentExam[];
  calendars: CalendarLink[];
  /** The day of the reader as an ISO date; exams before it are left out. */
  today: string;
}

/**
 * The upcoming exams of one student from every published schedule, by date as in `ExamScheduleView`
 * (design D5.1 exception: a day has few exams), and the calendars of the student's group.
 */
export function StudentExamList({ exams, calendars, today }: Props) {
  const days = useMemo(
    () =>
      byDate(
        exams
          // ISO dates sort as text.
          .filter(({ exam }) => !exam.date || exam.date >= today)
          // Two schedules can use the same exam id.
          .map(({ examScheduleId, exam }) => ({ ...exam, id: `${examScheduleId}/${exam.id}` })),
      ),
    [exams, today],
  );

  return (
    <Stack spacing={2}>
      {/* design D9.1 exception: a result, there is nothing to do next. */}
      {days.length === 0 && <Alert severity="info">Няма предстоящи изпити.</Alert>}
      {days.map((day) => {
        const label = day.date ? dateLabel(day.date) : 'без дата';
        return (
          <Box key={label} component="section" aria-label={label}>
            <Typography variant="subtitle1" component="h3" sx={{ py: 1 }}>
              {label}
            </Typography>
            <Divider />
            <Stack divider={<Divider />}>
              {day.exams.map((exam) => (
                <ExamRow key={exam.id} exam={exam} />
              ))}
            </Stack>
          </Box>
        );
      })}
      {calendars.map((link) => (
        <CalendarLinkPanel key={link.url} link={link} />
      ))}
    </Stack>
  );
}
