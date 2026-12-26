import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AvailabilitySlot } from '../api/client';
import { DEFAULT_GRID } from '../lib/format';
import { AvailabilityGrid, paint } from './AvailabilityGrid';

function grid(slots: AvailabilitySlot[] = []) {
  const onChange = vi.fn();
  render(<AvailabilityGrid grid={DEFAULT_GRID} slots={slots} onChange={onChange} />);
  return onChange;
}

describe('AvailabilityGrid', () => {
  it('shows every day and hour of the grid with what is entered', () => {
    grid([{ day: 'TUESDAY', hour: 5, kind: 'UNWANTED' }]);
    expect(screen.getAllByRole('gridcell')).toHaveLength(5 * 13);
    expect(screen.getByRole('gridcell', { name: 'вторник, 5. час: Нежелано' })).toBeInTheDocument();
    expect(screen.getByRole('gridcell', { name: 'понеделник, 1. час: свободно' })).toBeInTheDocument();
  });

  it('paints a cell with the chosen brush on click', () => {
    const onChange = grid();
    fireEvent.click(screen.getByRole('button', { name: 'Предпочитано' }));
    fireEvent.mouseDown(screen.getByRole('gridcell', { name: 'сряда, 3. час: свободно' }));
    expect(onChange).toHaveBeenCalledWith([{ day: 'WEDNESDAY', hour: 3, kind: 'PREFERRED' }]);
  });

  it('paints while dragging over cells', () => {
    const onChange = grid();
    fireEvent.mouseDown(screen.getByRole('gridcell', { name: 'петък, 1. час: свободно' }));
    fireEvent.mouseEnter(screen.getByRole('gridcell', { name: 'петък, 2. час: свободно' }));
    expect(onChange).toHaveBeenLastCalledWith([{ day: 'FRIDAY', hour: 2, kind: 'UNAVAILABLE' }]);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('clears an entry with the clear brush', () => {
    const onChange = grid([{ day: 'MONDAY', hour: 1, kind: 'UNAVAILABLE' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Изчисти' }));
    fireEvent.mouseDown(screen.getByRole('gridcell', { name: 'понеделник, 1. час: Невъзможно' }));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('moves with the arrow keys and paints with Space and Enter', () => {
    const onChange = grid();
    const first = screen.getByRole('gridcell', { name: 'понеделник, 1. час: свободно' });
    expect(first).toHaveAttribute('tabindex', '0');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    const tuesday = screen.getByRole('gridcell', { name: 'вторник, 1. час: свободно' });
    expect(tuesday).toHaveFocus();
    fireEvent.keyDown(tuesday, { key: 'ArrowDown' });
    const second = screen.getByRole('gridcell', { name: 'вторник, 2. час: свободно' });
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('tabindex', '0');
    expect(first).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(second, { key: ' ' });
    expect(onChange).toHaveBeenLastCalledWith([{ day: 'TUESDAY', hour: 2, kind: 'UNAVAILABLE' }]);
    fireEvent.keyDown(second, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('stops at the edges of the grid', () => {
    grid();
    const first = screen.getByRole('gridcell', { name: 'понеделник, 1. час: свободно' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowUp' });
    fireEvent.keyDown(first, { key: 'ArrowLeft' });
    expect(first).toHaveFocus();
  });

  it('paint replaces the entry of the same hour', () => {
    const slots: AvailabilitySlot[] = [{ day: 'MONDAY', hour: 1, kind: 'UNWANTED' }];
    expect(paint(slots, 'MONDAY', 1, 'PREFERRED')).toEqual([{ day: 'MONDAY', hour: 1, kind: 'PREFERRED' }]);
    expect(paint(slots, 'MONDAY', 2, 'CLEAR')).toEqual(slots);
  });
});
