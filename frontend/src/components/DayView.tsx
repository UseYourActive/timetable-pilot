import { Box, List, ListItem, ListItemText, Typography } from '@mui/material';
import { memo, useMemo } from 'react';
import type { Sheet, SheetEntry, TimeGrid } from '../api/client';
import { cancelledText, datedLabel, holidayText, isPartTime, runsIn, type TeachingWeek } from '../lib/teachingWeek';
import { ClassDetails } from './ClassDetails';

interface Day {
  key: string;
  label: string;
  entries: SheetEntry[];
  /** Text shown instead of the classes on a non-teaching day of the week. */
  holiday?: string;
}

/**
 * The classes of every day of a sheet, in order of their first hour. With a teaching week, a weekly
 * sheet keeps only the classes of that week, under dated days.
 */
export function sheetDays(sheet: Sheet, teachingWeek?: TeachingWeek): Day[] {
  const week = isPartTime(sheet) ? undefined : teachingWeek;
  return sheet.days.map((day) => ({
    key: `${day.day}-${day.date ?? ''}`,
    label: week ? datedLabel(day.label, day.day, week) : day.label,
    holiday: week && holidayText(day.day, week),
    entries: sheet.entries
      .filter((e) => e.day === day.day && (day.date === undefined || e.date === day.date) && (!week || runsIn(e, week)))
      .sort((a, b) => a.startHour - b.startHour || a.subgroup.localeCompare(b.subgroup)),
  }));
}

/** "07:15 – 08:45" from the first and the last hour of a class. */
export function classTime(entry: SheetEntry, hours: TimeGrid['hours']): string {
  const first = hours.find((h) => h.index === entry.startHour);
  const last = hours.find((h) => h.index === entry.startHour + entry.hours - 1);
  return first && last ? `${first.start} – ${last.end}` : `${entry.startHour} час`;
}

/** The hours of the weekly or of the part-time grid (R9). */
export function hoursOf(grid: TimeGrid, partTime: boolean): TimeGrid['hours'] {
  return partTime && grid.partTimeHours?.length ? grid.partTimeHours : grid.hours;
}

/**
 * A sheet as a list per day, for a phone: the grid of 13 hours does not fit a narrow screen.
 * The list is computed once per sheet and week (Q005), not on every render.
 */
export const DayView = memo(function DayView({ sheet, grid, week }: { sheet: Sheet; grid: TimeGrid; week?: TeachingWeek }) {
  const days = useMemo(() => sheetDays(sheet, week), [sheet, week]);
  const partTime = isPartTime(sheet);
  const hours = hoursOf(grid, partTime);
  // As in SheetView: the Bulgarian and the English group of a specialty must be told apart.
  const language = sheet.language === 'BULGARIAN' ? '' : ` (${sheet.language})`;
  return (
    <Box component="section" aria-label={`Разпис ${sheet.specialty} ${sheet.course} курс група ${sheet.group}${language} по дни`}>
      <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 700 }}>
        {sheet.specialtyShort}{language}, {sheet.course} курс, група {sheet.group} — {sheet.semester} {sheet.academicYear}
      </Typography>
      {days.map((day) => (
        <Box key={day.key} sx={{ mt: 1 }}>
          <Typography variant="subtitle2" component="h4">
            {day.label.charAt(0).toUpperCase() + day.label.slice(1)}
          </Typography>
          {day.holiday !== undefined || day.entries.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              {day.holiday ?? 'Няма занятия'}
            </Typography>
          ) : (
            <List dense disablePadding>
              {day.entries.map((entry, i) => (
                <ListItem key={`${entry.lessonId}-${i}`} disableGutters divider>
                  <ListItemText
                    primary={`${classTime(entry, hours)} · ${entry.subject} (${entry.typeLabel})`}
                    secondary={
                      <ClassDetails
                        cancelled={cancelledText(entry, partTime ? undefined : week)}
                        details={[
                          entry.room && `зала ${entry.room}`,
                          entry.teacher,
                          entry.subgroup !== '*' && `подгрупа ${entry.subgroup}`,
                          entry.weeks,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      />
                    }
                  />
                </ListItem>
              ))}
            </List>
          )}
        </Box>
      ))}
      {sheet.electives.length > 0 && (
        <Box sx={{ mt: 1 }}>
          <Typography variant="subtitle2" component="h4">
            Курсови проекти
          </Typography>
          <List dense disablePadding aria-label="Курсови проекти">
            {sheet.electives.map((project, i) => (
              <ListItem key={`${project}-${i}`} disableGutters divider>
                {/* A long word without spaces must not widen the page of a phone (D10.1). */}
                <ListItemText primary={project} sx={{ overflowWrap: 'anywhere' }} />
              </ListItem>
            ))}
          </List>
        </Box>
      )}
      {sheet.notes.length > 0 && (
        <Typography variant="body2" sx={{ mt: 1 }}>
          Забележка: {sheet.notes.join('; ')}
        </Typography>
      )}
    </Box>
  );
});
