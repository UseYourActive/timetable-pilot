import { Box } from '@mui/material';
import type { Sheet, SheetCell, TimeGrid } from '../api/client';
import { entryLines, hourParts } from '../lib/format';

/**
 * One stylesheet for every sheet: plain table elements render fast even for the whole university
 * (hundreds of sheets, tens of thousands of cells).
 */
const STYLES = {
  fontFamily: '"Times New Roman", Times, serif',
  overflowX: 'auto',
  mb: 4,
  '& table': { borderCollapse: 'collapse', width: '100%', minWidth: 1000, tableLayout: 'fixed' },
  '& td, & th': {
    border: '1px solid #000',
    textAlign: 'center',
    verticalAlign: 'middle',
    padding: '2px',
    fontSize: 12,
  },
  '& .big': { fontSize: 18, fontWeight: 700, fontStyle: 'italic' },
  '& .title': { fontSize: 18, fontWeight: 700 },
  '& .label': { fontSize: 11 },
  '& th.hour': { fontWeight: 400, fontSize: 11, whiteSpace: 'nowrap' },
  '& td.day': { fontSize: 11 },
  '& tr.day-start td': { borderTop: '2px solid #000' },
  '& td.shaded': { backgroundColor: '#c0c0c0' },
  '& .lecture': { fontWeight: 700 },
  '& .exercise': { fontStyle: 'italic' },
  '& .entry + .entry': { borderTop: '1px dotted #555', marginTop: '2px', paddingTop: '2px' },
  '& .line + .line': { marginTop: '4px' },
  '& .below': { mt: 1, fontSize: 13 },
  '& ol': { margin: 0 },
} as const;

/**
 * One timetable sheet in the official layout (docs/reference/example-timetable.png): the same
 * grid the HTML export renders, from the layout the API computes.
 */
export function SheetView({ sheet, grid }: { sheet: Sheet; grid: TimeGrid }) {
  const language = sheet.language === 'BULGARIAN' ? '' : ` (${sheet.language})`;
  // A part-time sheet (R9) has dated rows, the part-time column labels (break 13:15–14:00) and,
  // as on the official part-time sheets, no stream cell.
  const partTime = sheet.days.some((day) => day.date);
  const hours = partTime && grid.partTimeHours?.length ? grid.partTimeHours : grid.hours;
  const labels = partTime ? ['курс', 'спец.', 'група'] : ['курс', 'поток', 'спец.', 'група'];
  return (
    <Box
      component="section"
      aria-label={`Разпис ${sheet.specialty} ${sheet.course} курс група ${sheet.group}${language}`}
      sx={STYLES}
    >
      <table>
        <colgroup>
          <col style={{ width: 80 }} />
          {hours.map((h) => (
            <col key={h.index} />
          ))}
        </colgroup>
        <tbody>
          <tr>
            <td colSpan={2} className="big">
              {sheet.academicYear}
            </td>
            <td colSpan={2} className="big">
              {sheet.semester}
            </td>
            <td colSpan={6} rowSpan={2} className="title">
              РАЗПИС НА УЧЕБНИТЕ ЗАНЯТИЯ
            </td>
            <td className="big">{sheet.courseRoman ?? String(sheet.course)}</td>
            {!partTime && <td className="big">{sheet.stream || '—'}</td>}
            <td className="big" colSpan={partTime ? 2 : undefined} title={sheet.specialty}>
              {`${sheet.specialtyShort}${language}`}
            </td>
            <td className="big">{sheet.group}</td>
          </tr>
          <tr>
            <td colSpan={2} className="label">
              учебна година
            </td>
            <td colSpan={2} className="label">
              семестър
            </td>
            {labels.map((label) => (
              <td
                key={label}
                className="label"
                colSpan={partTime && label === 'спец.' ? 2 : undefined}
              >
                {label}
              </td>
            ))}
          </tr>
          <tr>
            <th className="hour">ден/час</th>
            {hours.map((h) => {
              const start = hourParts(h.start);
              const end = hourParts(h.end);
              return (
                <th key={h.index} className="hour">
                  {start.hour}
                  <sup>{start.minutes}</sup> - {end.hour}
                  <sup>{end.minutes}</sup>
                </th>
              );
            })}
          </tr>
          {sheet.days.map((day) =>
            day.rows.map((row, r) => (
              <tr key={`${day.day}-${row.subgroup}`} className={r === 0 ? 'day-start' : undefined}>
                {r === 0 && (
                  <td rowSpan={day.rows.length} className="day" style={{ height: 56 * day.rows.length }}>
                    {day.label}
                  </td>
                )}
                {row.cells.map((cell) => (
                  <Cell key={cell.startHour} cell={cell} sheet={sheet} />
                ))}
              </tr>
            )),
          )}
        </tbody>
      </table>
      {sheet.electives.length > 0 && (
        <div className="below">
          <b>Курсови проекти:</b> {sheet.electives.join('; ')}
        </div>
      )}
      {sheet.notes.length > 0 && (
        <div className="below">
          Забележка:
          <ol>
            {sheet.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ol>
        </div>
      )}
    </Box>
  );
}

function Cell({ cell, sheet }: { cell: SheetCell; sheet: Sheet }) {
  return (
    <td
      colSpan={cell.colSpan}
      rowSpan={cell.rowSpan}
      data-shaded={cell.shaded || undefined}
      className={cell.shaded ? 'shaded' : undefined}
    >
      {cell.entries.map((index, i) => {
        const entry = sheet.entries[index];
        return (
          <div
            key={`${entry.lessonId}-${i}`}
            title={`${entry.subject} – ${entry.teacher}`}
            className={`entry ${entry.type === 'LECTURE' ? 'lecture' : 'exercise'}`}
          >
            {entryLines(entry).map((line, j) => (
              <div key={j} className="line">
                {line}
              </div>
            ))}
          </div>
        );
      })}
    </td>
  );
}
