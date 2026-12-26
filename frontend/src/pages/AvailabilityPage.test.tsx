import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import { DEFAULT_GRID } from '../lib/format';
import { AvailabilityPage } from './AvailabilityPage';

function answer(data: unknown) {
  return Promise.resolve({ data, error: undefined, response: new Response() }) as never;
}

describe('AvailabilityPage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('loads a teacher, paints an hour and saves the week', async () => {
    const entered = { teacher: 'ДОЦ А', slots: [{ day: 'MONDAY', hour: 1, kind: 'UNWANTED' }] };
    vi.spyOn(api, 'GET').mockReturnValue(answer([entered, { teacher: 'ГЛ АС Б', slots: [] }]));
    const put = vi.spyOn(api, 'PUT').mockImplementation(((_: string, init: { body: unknown }) =>
      answer(init.body)) as never);
    render(<AvailabilityPage grid={DEFAULT_GRID} />);

    const input = await screen.findByLabelText('Преподавател');
    fireEvent.mouseDown(input);
    fireEvent.click(await within(await screen.findByRole('listbox')).findByText('ДОЦ А'));
    expect(screen.getByRole('gridcell', { name: 'понеделник, 1. час: Нежелано' })).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole('gridcell', { name: 'вторник, 3. час: свободно' }));
    fireEvent.click(screen.getByRole('button', { name: 'Запази' }));

    expect(await screen.findByText('Записано.')).toBeInTheDocument();
    expect(put).toHaveBeenCalledWith('/api/teacher-availability', {
      body: {
        teacher: 'ДОЦ А',
        slots: [
          { day: 'MONDAY', hour: 1, kind: 'UNWANTED' },
          { day: 'TUESDAY', hour: 3, kind: 'UNAVAILABLE' },
        ],
      },
    });
  });
});
