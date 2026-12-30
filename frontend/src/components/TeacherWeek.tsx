import { Box, List, ListItem, ListItemText, Paper, Typography } from '@mui/material';
import { memo, useMemo } from 'react';
import type { Sheet, TimeGrid } from '../api/client';
import { earlierText } from '../lib/earlierPlace';
import { hoursOf } from '../lib/format';
import { teacherDays } from '../lib/teacherWeek';
import { cancelledText, type TeachingWeek } from '../lib/teachingWeek';
import { ClassDetails } from './ClassDetails';
import { classTime } from './DayView';

interface Props {
  /** The sheets found for one teacher; each holds only the classes of this teacher. */
  sheets: Sheet[];
  grid: TimeGrid;
  /** Other filters are chosen too, so classes and groups of the teacher can be missing. */
  narrowed?: boolean;
  /** Shows only the classes of this teaching week; without it the whole term. */
  week?: TeachingWeek;
}

/**
 * The whole week of a teacher in one list by day, each class once with all its groups (F11).
 * The list is computed once per answer of the server and week (Q005), not on every render.
 */
export const TeacherWeek = memo(function TeacherWeek({ sheets, grid, narrowed = false, week }: Props) {
  const days = useMemo(() => teacherDays(sheets, week), [sheets, week]);
  if (days.length === 0 && !week) return null;
  return (
    <Paper component="section" aria-label="Седмицата на преподавателя" sx={{ p: 2 }}>
      <Typography variant="h6" component="h2">
        Седмицата на преподавателя
      </Typography>
      {narrowed && (
        <Typography variant="body2" color="text.secondary">
          Показани са само занятията и групите, които отговарят на всички избрани филтри.
        </Typography>
      )}
      {days.length === 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          Няма занятия през тази седмица.
        </Typography>
      )}
      {days.map((day) => (
        <Box key={day.key} sx={{ mt: 1 }}>
          <Typography variant="subtitle2" component="h3">
            {day.label.charAt(0).toUpperCase() + day.label.slice(1)}
          </Typography>
          {day.holiday !== undefined ? (
            <Typography variant="body2" color="text.secondary">
              {day.holiday}
            </Typography>
          ) : (
            <List dense disablePadding>
              {day.classes.map(({ entry, groups }) => (
                <ListItem key={entry.lessonId} disableGutters divider>
                  <ListItemText
                    primary={`${classTime(entry, hoursOf(grid, !!day.date))} · ${entry.subject} (${entry.typeLabel})`}
                    secondary={
                      <ClassDetails
                        cancelled={cancelledText(entry, day.date ? undefined : week)}
                        earlier={earlierText(entry, grid)}
                        details={[entry.room && `зала ${entry.room}`, entry.weeks, groups.join('; ')].filter(Boolean).join(' · ')}
                      />
                    }
                    sx={{ overflowWrap: 'anywhere' }}
                  />
                </ListItem>
              ))}
            </List>
          )}
        </Box>
      ))}
    </Paper>
  );
});
