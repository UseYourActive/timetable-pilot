import { Box, Tooltip, Typography } from '@mui/material';
import type { Sheet, SheetCell, TimeGrid } from '../api/client';
import { entryLines, hourParts } from '../lib/format';

const border = '1px solid #000';

const cellSx = {
  border,
  textAlign: 'center' as const,
  verticalAlign: 'middle' as const,
  padding: '2px',
  fontSize: 12,
};

/**
 * One timetable sheet in the official layout (docs/reference/example-timetable.png): the same
 * grid the HTML export renders, from the layout the API computes.
 */
export function SheetView({ sheet, grid }: { sheet: Sheet; grid: TimeGrid }) {
  const hours = grid.hours;
  const language = sheet.language === 'BULGARIAN' ? '' : ` (${sheet.language})`;
  return (
    <Box
      component="section"
      aria-label={`Разпис ${sheet.specialty} ${sheet.course} курс група ${sheet.group}${language}`}
      sx={{ mb: 4, overflowX: 'auto', fontFamily: '"Times New Roman", Times, serif' }}
    >
      <Box component="table" sx={{ borderCollapse: 'collapse', width: '100%', minWidth: 1000, tableLayout: 'fixed' }}>
        <colgroup>
          <col style={{ width: 80 }} />
          {hours.map((h) => (
            <col key={h.index} />
          ))}
        </colgroup>
        <tbody>
          <tr>
            <Box component="td" colSpan={2} sx={{ ...cellSx, fontSize: 18, fontWeight: 700, fontStyle: 'italic' }}>
              {sheet.academicYear}
            </Box>
            <Box component="td" colSpan={2} sx={{ ...cellSx, fontSize: 18, fontWeight: 700, fontStyle: 'italic' }}>
              {sheet.semester}
            </Box>
            <Box component="td" colSpan={6} rowSpan={2} sx={{ ...cellSx, fontSize: 18, fontWeight: 700 }}>
              РАЗПИС НА УЧЕБНИТЕ ЗАНЯТИЯ
            </Box>
            {[sheet.courseRoman ?? String(sheet.course), sheet.stream || '—', `${sheet.specialtyShort}${language}`, sheet.group].map(
              (value, i) => (
                <Box
                  component="td"
                  key={i}
                  title={i === 2 ? sheet.specialty : undefined}
                  sx={{ ...cellSx, fontSize: 18, fontWeight: 700, fontStyle: 'italic' }}
                >
                  {value}
                </Box>
              ),
            )}
          </tr>
          <tr>
            {['учебна година', 'семестър'].map((label) => (
              <Box component="td" colSpan={2} key={label} sx={{ ...cellSx, fontSize: 11 }}>
                {label}
              </Box>
            ))}
            {['курс', 'поток', 'спец.', 'група'].map((label) => (
              <Box component="td" key={label} sx={{ ...cellSx, fontSize: 11 }}>
                {label}
              </Box>
            ))}
          </tr>
          <tr>
            <Box component="th" sx={{ ...cellSx, fontWeight: 400 }}>
              ден/час
            </Box>
            {hours.map((h) => {
              const start = hourParts(h.start);
              const end = hourParts(h.end);
              return (
                <Box component="th" key={h.index} sx={{ ...cellSx, fontWeight: 400, fontSize: 11, whiteSpace: 'nowrap' }}>
                  {start.hour}
                  <sup>{start.minutes}</sup> - {end.hour}
                  <sup>{end.minutes}</sup>
                </Box>
              );
            })}
          </tr>
          {sheet.days.map((day) =>
            day.rows.map((row, r) => (
              <tr key={`${day.day}-${row.subgroup}`} style={r === 0 ? { borderTop: '2px solid #000' } : undefined}>
                {r === 0 && (
                  <Box component="td" rowSpan={day.rows.length} sx={{ ...cellSx, fontSize: 11, height: 56 * day.rows.length }}>
                    {day.label}
                  </Box>
                )}
                {row.cells.map((cell) => (
                  <Cell key={`${cell.startHour}`} cell={cell} sheet={sheet} />
                ))}
              </tr>
            )),
          )}
        </tbody>
      </Box>
      {sheet.electives.length > 0 && (
        <Typography variant="body2" sx={{ mt: 1 }}>
          <b>Курсови проекти:</b> {sheet.electives.join('; ')}
        </Typography>
      )}
      {sheet.notes.length > 0 && (
        <Box sx={{ mt: 1, fontSize: 13 }}>
          Забележка:
          <ol style={{ margin: 0 }}>
            {sheet.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ol>
        </Box>
      )}
    </Box>
  );
}

function Cell({ cell, sheet }: { cell: SheetCell; sheet: Sheet }) {
  const entries = cell.entries.map((i) => sheet.entries[i]);
  return (
    <Box
      component="td"
      colSpan={cell.colSpan}
      rowSpan={cell.rowSpan}
      data-shaded={cell.shaded || undefined}
      sx={{ ...cellSx, backgroundColor: cell.shaded ? '#c0c0c0' : undefined }}
    >
      {entries.map((entry, i) => (
        <Tooltip key={`${entry.lessonId}-${i}`} title={`${entry.subject} – ${entry.teacher}`}>
          <Box
            sx={{
              fontWeight: entry.type === 'LECTURE' ? 700 : 400,
              fontStyle: entry.type === 'LECTURE' ? 'normal' : 'italic',
              borderTop: i > 0 ? '1px dotted #555' : undefined,
              pt: i > 0 ? 0.5 : 0,
            }}
          >
            {entryLines(entry).map((line, j) => (
              <Box key={j} sx={{ mt: j > 0 ? 0.5 : 0 }}>
                {line}
              </Box>
            ))}
          </Box>
        </Tooltip>
      ))}
    </Box>
  );
}
