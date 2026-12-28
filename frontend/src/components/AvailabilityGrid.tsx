import { Box, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useRef, useState, type KeyboardEvent } from 'react';
import type { AvailabilitySlot, TimeGrid } from '../api/client';
import { colors } from '../theme';

export type Kind = AvailabilitySlot['kind'];
type Day = AvailabilitySlot['day'];
/** The brush: a kind, or CLEAR to remove an entry. */
export type Brush = Kind | 'CLEAR';

export const KIND_LABELS: Record<Brush, string> = {
  UNAVAILABLE: 'Невъзможно',
  UNWANTED: 'Нежелано',
  PREFERRED: 'Предпочитано',
  CLEAR: 'Изчисти',
};

const COLORS: Record<Kind, string> = colors.availability;

const key = (day: string, hour: number) => `${day}/${hour}`;

/** The slots with one cell painted with the brush. */
export function paint(slots: AvailabilitySlot[], day: Day, hour: number, brush: Brush): AvailabilitySlot[] {
  const rest = slots.filter((s) => !(s.day === day && s.hour === hour));
  return brush === 'CLEAR' ? rest : [...rest, { day, hour, kind: brush }];
}

/**
 * A teacher's week as a grid of days and academic hours that can be painted (F6): pick a brush, then
 * click or drag over cells, or move with the arrow keys and paint with Space or Enter.
 */
export function AvailabilityGrid({
  grid,
  slots,
  onChange,
}: {
  grid: TimeGrid;
  slots: AvailabilitySlot[];
  onChange: (slots: AvailabilitySlot[]) => void;
}) {
  const [brush, setBrush] = useState<Brush>('UNAVAILABLE');
  const [focus, setFocus] = useState({ row: 0, col: 0 });
  const dragging = useRef(false);
  const cells = useRef<Record<string, HTMLTableCellElement | null>>({});
  const byKey = new Map(slots.map((s) => [key(s.day, s.hour), s.kind]));
  const days = grid.days.map((d) => ({ ...d, day: d.day as Day }));

  function apply(day: Day, hour: number) {
    if (byKey.get(key(day, hour)) === (brush === 'CLEAR' ? undefined : brush)) return;
    onChange(paint(slots, day, hour, brush));
  }

  function move(row: number, col: number) {
    const r = Math.max(0, Math.min(grid.hours.length - 1, row));
    const c = Math.max(0, Math.min(days.length - 1, col));
    setFocus({ row: r, col: c });
    cells.current[key(days[c].day, grid.hours[r].index)]?.focus();
  }

  function onKey(e: KeyboardEvent, row: number, col: number) {
    const moves: Record<string, [number, number]> = {
      ArrowUp: [row - 1, col],
      ArrowDown: [row + 1, col],
      ArrowLeft: [row, col - 1],
      ArrowRight: [row, col + 1],
    };
    if (e.key in moves) {
      e.preventDefault();
      move(...moves[e.key]);
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      apply(days[col].day, grid.hours[row].index);
    }
  }

  return (
    <Box onMouseUp={() => (dragging.current = false)} onMouseLeave={() => (dragging.current = false)}>
      <ToggleButtonGroup
        exclusive
        size="small"
        value={brush}
        onChange={(_, value: Brush | null) => value && setBrush(value)}
        aria-label="Четка"
        sx={{ mb: 1, flexWrap: 'wrap' }}
      >
        {(Object.keys(KIND_LABELS) as Brush[]).map((b) => (
          <ToggleButton key={b} value={b}>
            {KIND_LABELS[b]}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      {/* On a narrow screen only the week scrolls sideways, not the page. */}
      <Box sx={{ overflowX: 'auto', maxWidth: '100%' }}>
        <table
          role="grid"
          aria-label="Седмица на преподавателя"
          style={{ borderCollapse: 'collapse', userSelect: 'none' }}
        >
          <thead>
            <tr>
              <th scope="col">Час</th>
              {days.map((d) => (
                <th key={d.day} scope="col">
                  {d.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.hours.map((h, row) => (
              <tr key={h.index}>
                <th scope="row" style={{ fontWeight: 'normal', paddingRight: 8 }}>
                  {h.index}. {h.start}–{h.end}
                </th>
                {days.map((d, col) => {
                  const kind = byKey.get(key(d.day, h.index));
                  return (
                    <td
                      key={d.day}
                      role="gridcell"
                      ref={(el) => {
                        cells.current[key(d.day, h.index)] = el;
                      }}
                      tabIndex={focus.row === row && focus.col === col ? 0 : -1}
                      aria-label={`${d.label}, ${h.index}. час: ${kind ? KIND_LABELS[kind] : 'свободно'}`}
                      aria-selected={kind !== undefined}
                      onMouseDown={() => {
                        dragging.current = true;
                        setFocus({ row, col });
                        apply(d.day, h.index);
                      }}
                      onMouseEnter={() => dragging.current && apply(d.day, h.index)}
                      onFocus={() => setFocus({ row, col })}
                      onKeyDown={(e) => onKey(e, row, col)}
                      style={{
                        minWidth: 56,
                        width: 96,
                        height: 24,
                        border: `1px solid ${colors.divider}`,
                        textAlign: 'center',
                        cursor: 'pointer',
                        background: kind ? COLORS[kind] : undefined,
                      }}
                    >
                      {kind ? <Typography variant="caption">{KIND_LABELS[kind]}</Typography> : ''}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </Box>
    </Box>
  );
}
