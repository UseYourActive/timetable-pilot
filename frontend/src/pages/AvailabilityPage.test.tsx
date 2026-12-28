import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import { DEFAULT_GRID } from '../lib/format';
import { AvailabilityPage, failure } from './AvailabilityPage';

function answer(data: unknown) {
  return Promise.resolve({ data, error: undefined, response: new Response() }) as never;
}

describe('AvailabilityPage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('loads a teacher, paints an hour and saves the week', async () => {
    const entered = { teacher: 'ДОЦ А', slots: [{ day: 'MONDAY', hour: 1, kind: 'UNWANTED' }] };
    vi.spyOn(api, 'GET').mockReturnValue(answer([entered, { teacher: 'ГЛ АС Б', slots: [] }]));
    const put = vi
      .spyOn(api, 'PUT')
      .mockImplementation(((_: string, init: { body: unknown }) => answer(init.body)) as never);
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

  it('shows a progress indicator while the teachers load', () => {
    vi.spyOn(api, 'GET').mockReturnValue(new Promise(() => undefined) as never);
    render(<AvailabilityPage grid={DEFAULT_GRID} />);

    expect(screen.getByRole('progressbar', { name: 'Зареждане на преподавателите' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Преподавател')).not.toBeInTheDocument();
  });

  it('points to the import when there are no teachers', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(answer([]));
    render(<AvailabilityPage grid={DEFAULT_GRID} />);

    expect(await screen.findByText(/Още няма преподаватели.*„Импорт“/)).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('says in Bulgarian that loading failed and loads again on request', async () => {
    const get = vi
      .spyOn(api, 'GET')
      .mockReturnValueOnce(Promise.reject(new TypeError('Failed to fetch')) as never)
      .mockReturnValueOnce(answer([{ teacher: 'ДОЦ А', slots: [] }]));
    render(<AvailabilityPage grid={DEFAULT_GRID} />);

    expect(await screen.findByText(/Преподавателите не могат да се заредят/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Опитай отново' }));

    expect(await screen.findByLabelText('Преподавател')).toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('says in Bulgarian that saving failed', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(answer([{ teacher: 'ДОЦ А', slots: [] }]));
    vi.spyOn(api, 'PUT').mockReturnValue(
      Promise.resolve({ data: undefined, error: {}, response: new Response(null, { status: 500 }) }) as never,
    );
    render(<AvailabilityPage grid={DEFAULT_GRID} />);

    fireEvent.mouseDown(await screen.findByLabelText('Преподавател'));
    fireEvent.click(await within(await screen.findByRole('listbox')).findByText('ДОЦ А'));
    fireEvent.click(screen.getByRole('button', { name: 'Запази' }));

    expect(
      await screen.findByText('Не е записано. Сървърът не отговаря или върна грешка; опитайте отново.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/HTTP 500/)).not.toBeInTheDocument();
  });

  it('keeps a reason from the server but hides raw transport text', () => {
    expect(failure('Не е записано.', new Error('Липсва име на преподавател.'))).toBe(
      'Не е записано. Липсва име на преподавател.',
    );
    expect(failure('Не е записано.', new TypeError('Failed to fetch'))).toMatch(/Сървърът не отговаря/);
    expect(failure('Не е записано.', new Error('No academic hour 15'))).toMatch(/Сървърът не отговаря/);
    expect(failure('Не е записано.', new Error('HTTP 502'))).toMatch(/Сървърът не отговаря/);
  });

  it('shows a spinner in Запази and saves once while the answer is on its way', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(answer([{ teacher: 'ДОЦ А', slots: [] }]));
    const put = vi.spyOn(api, 'PUT').mockReturnValue(new Promise(() => undefined) as never);
    render(<AvailabilityPage grid={DEFAULT_GRID} />);
    fireEvent.mouseDown(await screen.findByLabelText('Преподавател'));
    fireEvent.click(await within(await screen.findByRole('listbox')).findByText('ДОЦ А'));

    const save = screen.getByRole('button', { name: 'Запази' });
    fireEvent.click(save);
    expect(within(save).getByRole('progressbar', { name: 'Записване' })).toBeInTheDocument();
    expect(save).toBeDisabled();
    fireEvent.click(save);
    expect(put).toHaveBeenCalledTimes(1);
  });
});
