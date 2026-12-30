import PushPinIcon from '@mui/icons-material/PushPin';
import { useMemo, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import type { Schemas, Sheet, SheetCell, SheetEntry, TimeGrid } from '../api/client';
import { earlierText } from '../lib/earlierPlace';
import { entryLines, formatPercent, hourParts, hoursOf, ROOM_TYPES } from '../lib/format';
import { sheetName } from '../lib/sheetName';
import { colors } from '../theme';
import { cancelledText, datedLabel, holidayText, isPartTime, runsIn, type TeachingWeek } from '../lib/teachingWeek';
import { ScrollArea } from './ScrollArea';

/**
 * One stylesheet for every sheet: plain table elements render fast even for the whole university
 * (hundreds of sheets, tens of thousands of cells).
 */
const STYLES = {
  fontFamily: '"Times New Roman", Times, serif',
  overflowX: 'auto',
  mb: 4,
  // The section takes the focus while it scrolls; the gap keeps the ring apart from the black lines (#935).
  '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: '2px' },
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
  // Black, because red on the grey of an even week does not reach 4.5:1 (#888).
  '& .cancelled': { border: '1px solid #000', fontWeight: 700, fontStyle: 'normal' },
  // Black for the same reason; a long name of a room must not widen the cell (#895).
  '& .earlier': { border: '1px dashed #000', fontWeight: 700, fontStyle: 'normal', overflowWrap: 'anywhere' },
  '& .below': { mt: 1, fontSize: 13 },
  '& ol': { margin: 0 },
} as const;

/** Only for an editable sheet, so the read-only view keeps exactly its stylesheet. */
const EDIT_STYLES = {
  '& .entry[data-lesson]': { cursor: 'grab' },
  '& .entry[data-lesson]:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' },
  '& .entry.selected': { backgroundColor: 'action.selected' },
  // Not success.light and error.light: the text on them does not reach 4.5:1 (#295).
  '& td.target-good': { backgroundColor: colors.availability.PREFERRED },
  '& td.target-bad': { backgroundColor: colors.availability.UNAVAILABLE },
  '& td.target-checking': { backgroundColor: 'action.hover' },
  '& td.target-refused': { backgroundColor: colors.availability.UNAVAILABLE },
  '& td.target-failed': { backgroundColor: 'action.hover' },
  '& .target-label': { fontWeight: 'bold' },
  '& .pin': { fontSize: 14, float: 'right' },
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
  const cell = (event.target as HTMLElement).closest?.<HTMLElement>('td[data-day]');
  if (!cell) return undefined;
  return { day: cell.dataset.day ?? '', startHour: Number(cell.dataset.hour) };
}

function entryOf(sheet: Sheet, event: { target: EventTarget }): SheetEntry | undefined {
  const element = (event.target as HTMLElement).closest?.<HTMLElement>('[data-entry]');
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

type SheetDay = Schemas['SheetDay'];

/** A day of the grid; in week mode a day without classes is one row with a text. */
interface GridDay extends SheetDay {
  text?: string;
}

/**
 * A cell with only its classes of the week. Classes of other weeks may have made it wider (odd and
 * even weeks share one cell), so it shrinks to the hours still taken; the rest become empty cells.
 */
function weekCells(cell: SheetCell, entries: SheetEntry[], week: TeachingWeek): SheetCell[] {
  const kept = cell.entries.filter((index) => runsIn(entries[index], week));
  const cellEnd = cell.startHour + cell.colSpan;
  const classes = kept.map((index) => entries[index]);
  const start = Math.max(cell.startHour, Math.min(cellEnd, ...classes.map((e) => e.startHour)));
  const end = Math.min(cellEnd, Math.max(start, ...classes.map((e) => e.startHour + e.hours)));
  const empty = (from: number, to: number): SheetCell[] =>
    Array.from({ length: to - from }, (_, i) => ({
      startHour: from + i, colSpan: 1, rowSpan: cell.rowSpan, entries: [], shaded: false,
    }));
  if (kept.length === 0) return empty(cell.startHour, cellEnd);
  return [
    ...empty(cell.startHour, start),
    {
      startHour: start,
      colSpan: end - start,
      rowSpan: cell.rowSpan,
      entries: kept,
      // As SheetLayout of the server: grey when every class of the cell runs in even weeks.
      shaded: classes.every((e) => e.parity === 'EVEN'),
    },
    ...empty(end, cellEnd),
  ];
}

/** The days of the grid in one teaching week; a part-time sheet keeps its own dated days. */
function gridDays(sheet: Sheet, week?: TeachingWeek): GridDay[] {
  if (!week || isPartTime(sheet)) return sheet.days;
  return sheet.days.map((day) => {
    const label = datedLabel(day.label, day.day, week);
    const holiday = holidayText(day.day, week);
    if (holiday !== undefined) return { ...day, label, text: holiday, holiday: true };
    const rows = day.rows.map((row) => ({
      ...row,
      cells: row.cells.flatMap((cell) => weekCells(cell, sheet.entries, week)),
    }));
    const free = rows.every((row) => row.cells.every((cell) => cell.entries.length === 0));
    return { ...day, label, rows, text: free ? 'Няма занятия' : undefined };
  });
}

/**
 * One timetable sheet in the official layout (docs/reference/example-timetable.png): the same
 * grid the HTML export renders, from the layout the API computes. With `week`, a weekly sheet shows
 * only the classes of that teaching week under dated days, and nothing can be moved. The sheet of a room
 * (`sheet.room`, #185) has the room, its type, seats and occupancy in the header instead of the group.
 */
export function SheetView({
  sheet,
  grid,
  editing: moving,
  week,
}: {
  sheet: Sheet;
  grid: TimeGrid;
  editing?: SheetEditing;
  week?: TeachingWeek;
}) {
  const editing = week ? undefined : moving;
  // Once per sheet and week, not on every render (Q005).
  const days = useMemo(() => gridDays(sheet, week), [sheet, week]);
  const language = sheet.language === 'BULGARIAN' ? '' : ` (${sheet.language})`;
  // A part-time sheet (R9) has dated rows, the part-time column labels (break 13:15–14:00) and,
  // as on the official part-time sheets, no stream cell.
  const partTime = isPartTime(sheet);
  const hours = hoursOf(grid, partTime);
  const room = sheet.room;
  const labels = partTime ? ['курс', 'спец.', 'група'] : ['курс', 'поток', 'спец.', 'група'];
  // The place a held class goes to is marked only on the sheets that hold the class; a sheet of
  // another group shares the grid but not the class. Once per sheet, not per cell (Q005).
  const held = editing?.selected;
  const target = held && sheet.entries.some((e) => e.lessonId === held) ? editing?.target : undefined;
  return (
    <ScrollArea label={sheetName(sheet)} sx={editing ? [STYLES, EDIT_STYLES] : STYLES}>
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
            {room ? (
              <RoomCells values={[room.id, ROOM_TYPES[room.type], String(room.capacity), formatPercent(room.occupancy)]} className="big" />
            ) : (
              <>
                <td className="big">{sheet.courseRoman ?? String(sheet.course)}</td>
                {!partTime && <td className="big">{sheet.stream || '—'}</td>}
                <td className="big" colSpan={partTime ? 2 : undefined} title={sheet.specialty}>
                  {`${sheet.specialtyShort}${language}`}
                </td>
                <td className="big">{sheet.group}</td>
              </>
            )}
          </tr>
          <tr>
            <td colSpan={2} className="label">
              учебна година
            </td>
            <td colSpan={2} className="label">
              семестър
            </td>
            {room && <RoomCells values={ROOM_LABELS} className="label" />}
            {!room && labels.map((label) => (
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
          {days.map((day) =>
            day.text !== undefined ? (
              <tr key={day.day} className="day-start">
                <td className="day" style={{ height: 56 }}>
                  {day.label}
                </td>
                <td colSpan={hours.length} className={day.holiday ? 'shaded' : undefined}>
                  {day.text}
                </td>
              </tr>
            ) : (
              day.rows.map((row, r) => (
                <tr key={`${day.day}-${row.subgroup}`} className={r === 0 ? 'day-start' : undefined}>
                  {r === 0 && (
                    <td rowSpan={day.rows.length} className="day" style={{ height: 56 * day.rows.length }}>
                      {day.label}
                    </td>
                  )}
                  {row.cells.map((cell) => (
                    <Cell key={cell.startHour} cell={cell} sheet={sheet} grid={grid} day={day.day} week={partTime ? undefined : week} editing={editing} target={target} />
                  ))}
                </tr>
              ))
            ),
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
    </ScrollArea>
  );
}

const ROOM_LABELS = ['зала', 'вид', 'места', 'заетост'];

/** The four header cells of a room sheet, in the place of course, stream, specialty and group. */
function RoomCells({ values, className }: { values: string[]; className: string }) {
  return values.map((value, i) => (
    // The name of the type is long, so it is written small.
    <td key={ROOM_LABELS[i]} className={i === 1 ? 'label' : className}>
      {value}
    </td>
  ));
}

/**
 * The name of a class that can be moved: what its cell shows, as WCAG 2.5.3 asks, then the full subject and the
 * teacher when the cell leaves them out.
 */
function entryName(entry: SheetEntry, ...marks: (string | undefined)[]): string {
  const shown = [...entryLines(entry), ...marks.filter(Boolean)].join(' ');
  return [shown, ...[entry.subject, entry.teacher].filter((text) => !shown.includes(text))].join(', ');
}

function Cell({
  cell,
  sheet,
  grid,
  day,
  week,
  editing,
  target,
}: {
  cell: SheetCell;
  sheet: Sheet;
  grid: TimeGrid;
  day: string;
  week?: TeachingWeek;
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
        const cancelled = cancelledText(entry, week);
        const earlier = earlierText(entry, grid);
        const selected = editing?.selected === entry.lessonId;
        // Pins matter only while editing (F2); the read-only sheet stays the official one.
        const pinned = editing && entry.pinned ? ', закрепено' : '';
        return (
          <div
            key={`${entry.lessonId}-${i}`}
            title={`${entry.subject} – ${entry.teacher}${pinned}`}
            className={`entry ${entry.type === 'LECTURE' ? 'lecture' : 'exercise'}${selected ? ' selected' : ''}`}
            {...(editing && {
              'data-entry': index,
              'data-lesson': entry.lessonId,
              draggable: true,
              tabIndex: 0,
              role: 'button',
              'aria-pressed': selected,
              'aria-label': `${entryName(entry, cancelled, earlier)}${pinned}`,
            })}
          >
            {pinned && <PushPinIcon className="pin" />}
            {entryLines(entry).map((line, j) => (
              <div key={j} className="line">
                {/* The space keeps the words of two lines apart where the text is read as one (#295). */}
                {`${line} `}
              </div>
            ))}
            {cancelled && <div className="line cancelled">{earlier ? `${cancelled} ` : cancelled}</div>}
            {earlier && <div className="line earlier">{earlier}</div>}
          </div>
        );
      })}
    </td>
  );
}
