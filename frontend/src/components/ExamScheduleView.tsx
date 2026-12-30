import DownloadIcon from '@mui/icons-material/Download';
import { Alert, Autocomplete, Box, Button, CircularProgress, Divider, Stack, TextField, Typography } from '@mui/material';
import { useMemo, useState, type ReactNode } from 'react';
import type { ExamExportQuery } from '../api/client';
import { byDate, dateLabel, filterExams, filterOptions, type ScheduledExam } from '../lib/exams';
import { useExportTab } from '../lib/useExportTab';
import { ExamRow } from './ExamRow';
import { useShowMore } from './ShowMore';

interface Props {
  exams: ScheduledExam[];
  /** The button of each exam, for staff who may change the schedule. */
  action?: (exam: ScheduledExam) => ReactNode;
  /** Loads the HTML export (F12) for the present filters; without it there is no button. */
  loadExport?: (filters: ExamExportQuery) => Promise<Blob>;
}

const noExport = () => Promise.reject<Blob>(new Error('no export'));

/**
 * The exam schedule as a list by date (a day has few exams, so a list reads better than a grid, also
 * on a phone; design D5.1 exception), filtered per group and per teacher. Regular and resit exams carry their own chip.
 */
export function ExamScheduleView({ exams, action, loadExport }: Props) {
  const [group, setGroup] = useState<string | null>(null);
  const [teacher, setTeacher] = useState<string | null>(null);
  const { exportToTab, exporting, exportError, clearExportError } = useExportTab(loadExport ?? noExport);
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
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: { md: 'center' } }}>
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
        {loadExport && (
          <Button
            variant="outlined"
            startIcon={
              exporting ? <CircularProgress size={16} color="inherit" aria-label="Експортиране" /> : <DownloadIcon />
            }
            onClick={() => void exportToTab({ group: group ?? undefined, teacher: teacher ?? undefined })}
            disabled={exporting}
          >
            HTML експорт
          </Button>
        )}
      </Stack>
      {exportError && (
        <Alert severity="error" onClose={clearExportError}>
          Експортът не може да бъде зареден. {exportError}
        </Alert>
      )}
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
              <ExamRow key={exam.id} exam={exam} detailed action={action?.(exam)} />
            ))}
          </Stack>
        </Box>
      ))}
      {more}
    </Stack>
  );
}
