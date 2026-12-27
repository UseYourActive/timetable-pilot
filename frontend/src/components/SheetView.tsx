import { Box } from '@mui/material';
import type { DragEvent, KeyboardEvent, MouseEvent } from 'react';
import type { Sheet, SheetCell, SheetEntry, TimeGrid } from '../api/client';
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

/** Only for an editable sheet, so the read-only view keeps exactly its stylesheet. */
const EDIT_STYLES = {
  '& .entry[data-lesson]': { cursor: 'grab' },
  '& .entry[data-lesson]:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' },
  '& .entry.selected': { backgroundColor: 'action.selected' },
  '& td.target-good': { backgroundColor: 'success.light' },
  '& td.target-bad': { backgroundColor: 'error.light' },
  '& td.target-checking': { backgroundColor: 'action.hover' },
  '& td.target-refused': { backgroundColor: 'error.light' },
  '& td.target-failed': { backgroundColor: 'action.hover' },
  '& .target-label': { fontWeight: 'bold' },
} as const;

/**
 * The word in the marked cell, so a good place differs from a bad one without its colour (D2.2).
 */
export const TARGET_LABELS: Record<MoveTarget['state'], string> = {
  checking: 'Проверка…',
  good: '✓ Допустимо',
  bad: '✕ Нарушава твърдо правило',
  refused: '✕ Недопустимо място',
  failed: '? Проверката не успя',
};

/** Where a held class would go, and what the preview said about it. */
export interface MoveTarget {
  day: string;
  startHour: number;
  hours: number;
  /**
   * refused: the server does not allow the place at all (R1, R9, R12);
   * failed: the preview could not be asked (network or server error), so nothing is known.
   */
  state: 'checking' | 'good' | 'bad' | 'refused' | 'failed';
}

/**
 * Moving classes by hand. The sheet hands every event to these callbacks through one handler per
 * table, so an editable grid costs no more per cell than the read-only one (Q005).
 */
export interface SheetEditing {
  selected?: string;
  target?: MoveTarget;
  onSelect: (entry: SheetEntry) => void;
  /** A class is held over a place (drag) or dropped on it. */
  onTarget: (lessonId: string, day: string, startHour: number) => void;
  /** Arrow keys on the held class: hours to the right, days down. */
  onNudge: (entry: SheetEntry, days: number, hours: number) => void;
  onCancel: () => void;
}

const DRAG_TYPE = 'text/plain';

function place(event: { target: EventTarget }): { day: string; startHour: number } | undefined {
  const cell = (event.target as HTMLElement).closest?.('td[data-day]') as HTMLElement | null;
  if (!cell) return undefined;
  return { day: cell.dataset.day ?? '', startHour: Number(cell.dataset.hour) };
}

function entryOf(sheet: Sheet, event: { target: EventTarget }): SheetEntry | undefined {
  const element = (event.target as HTMLElement).closest?.('[data-entry]') as HTMLElement | null;
  return element ? sheet.entries[Number(element.dataset.entry)] : undefined;
}

function handlers(sheet: Sheet, editing: SheetEditing) {
  let over: string | undefined;
  return {
    onClick: (event: MouseEvent) => {
      const entry = entryOf(sheet, event);
      if (entry) editing.onSelect(entry);
    },
    onDragStart: (event: DragEvent) => {
      const entry = entryOf(sheet, event);
      if (!entry) return;
      event.dataTransfer?.setData(DRAG_TYPE, entry.lessonId);
      if (editing.selected !== entry.lessonId) editing.onSelect(entry);
    },
    onDragOver: (event: DragEvent) => {
      const target = place(event);
      if (!target) return;
      event.preventDefault();
      const key = `${target.day}-${target.startHour}`;
      if (key !== over && editing.selected) {
        over = key;
        editing.onTarget(editing.selected, target.day, target.startHour);
      }
    },
    onDrop: (event: DragEvent) => {
      const target = place(event);
      const lessonId = event.dataTransfer?.getData(DRAG_TYPE) || editing.selected;
      over = undefined;
      if (!target || !lessonId) return;
      event.preventDefault();
      editing.onTarget(lessonId, target.day, target.startHour);
    },
    onKeyDown: (event: KeyboardEvent) => {
      const entry = entryOf(sheet, event);
      if (!entry) return;
      const arrows: Record<string, [number, number]> = {
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
      };
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        editing.onSelect(entry);
      } else if (event.key === 'Escape') {
        editing.onCancel();
      } else if (arrows[event.key] && editing.selected === entry.lessonId) {
        event.preventDefault();
        editing.onNudge(entry, ...arrows[event.key]);
      }
    },
  };
}

/**
 * One timetable sheet in the official layout (docs/reference/example-timetable.png): the same
 * grid the HTML export renders, from the layout the API computes.
 */
export function SheetView({ sheet, grid, editing }: { sheet: Sheet; grid: TimeGrid; editing?: SheetEditing }) {
  const language = sheet.language === 'BULGARIAN' ? '' : ` (${sheet.language})`;
  // A part-time sheet (R9) has dated rows, the part-time column labels (break 13:15–14:00) and,
  // as on the official part-time sheets, no stream cell.
  const partTime = sheet.days.some((day) => day.date);
  const hours = partTime && grid.partTimeHours?.length ? grid.partTimeHours : grid.hours;
  const labels = partTime ? ['курс', 'спец.', 'група'] : ['курс', 'поток', 'спец.', 'група'];
  // The place a held class goes to is marked only on the sheets that hold the class; a sheet of
  // another group shares the grid but not the class. Once per sheet, not per cell (Q005).
  const held = editing?.selected;
  const target = held && sheet.entries.some((e) => e.lessonId === held) ? editing?.target : undefined;
  return (
    <Box
      component="section"
      aria-label={`Разпис ${sheet.specialty} ${sheet.course} курс група ${sheet.group}${language}`}
      sx={editing ? [STYLES, EDIT_STYLES] : STYLES}
    >
      <table {...(editing ? handlers(sheet, editing) : {})}>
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
                  <Cell key={cell.startHour} cell={cell} sheet={sheet} day={day.day} editing={editing} target={target} />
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

function Cell({
  cell,
  sheet,
  day,
  editing,
  target,
}: {
  cell: SheetCell;
  sheet: Sheet;
  day: string;
  editing?: SheetEditing;
  target?: MoveTarget;
}) {
  const marked =
    target &&
    target.day === day &&
    cell.startHour < target.startHour + target.hours &&
    target.startHour < cell.startHour + cell.colSpan;
  const className = [cell.shaded ? 'shaded' : '', marked ? `target-${target.state}` : ''].filter(Boolean).join(' ');
  // The word goes into the cell where the held class would start, once per target.
  const labelled = marked && cell.startHour <= target.startHour && target.startHour < cell.startHour + cell.colSpan;
  return (
    <td
      colSpan={cell.colSpan}
      rowSpan={cell.rowSpan}
      data-shaded={cell.shaded || undefined}
      className={className || undefined}
      data-day={editing ? day : undefined}
      data-hour={editing ? cell.startHour : undefined}
    >
      {labelled && (
        <div className="target-label">
          {TARGET_LABELS[target.state]}
        </div>
      )}
      {cell.entries.map((index, i) => {
        const entry = sheet.entries[index];
        const selected = editing?.selected === entry.lessonId;
        return (
          <div
            key={`${entry.lessonId}-${i}`}
            title={`${entry.subject} – ${entry.teacher}`}
            className={`entry ${entry.type === 'LECTURE' ? 'lecture' : 'exercise'}${selected ? ' selected' : ''}`}
            {...(editing && {
              'data-entry': index,
              'data-lesson': entry.lessonId,
              draggable: true,
              tabIndex: 0,
              role: 'button',
              'aria-pressed': selected,
              'aria-label': `${entry.typeLabel} ${entry.subject}, ${entry.teacher}, ${entry.room}`,
            })}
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
