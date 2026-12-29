import { ThemeProvider } from '@mui/material';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import { DEFAULT_GRID } from '../lib/format';
import { theme } from '../theme';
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
      .mockImplementation(((_: string, init: { body: unknown }) => answer(init.body)));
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

  it('keeps its own text for a teacher who is not in the list', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(answer([{ teacher: 'ДОЦ А', slots: [] }]));
    render(
      <ThemeProvider theme={theme}>
        <AvailabilityPage grid={DEFAULT_GRID} />
      </ThemeProvider>,
    );

    const input = await screen.findByLabelText('Преподавател');
    act(() => input.focus());
    fireEvent.change(input, { target: { value: 'zzz' } });
    expect(screen.getByText('Няма такъв преподавател')).toBeInTheDocument();
  });

  it('shows a progress indicator while the teachers load', () => {
    vi.spyOn(api, 'GET').mockReturnValue(new Promise(() => undefined));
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
      .mockReturnValueOnce(Promise.reject(new TypeError('Failed to fetch')))
      .mockReturnValueOnce(answer([{ teacher: 'ДОЦ А', slots: [] }]));
    render(<AvailabilityPage grid={DEFAULT_GRID} />);

    expect(await screen.findByText(/Преподавателите не могат да се заредят/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Опитай отново' }));

    expect(await screen.findByLabelText('Преподавател')).toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('shows the progress indicator instead of the error while the teachers are loaded again', async () => {
    let resolve: (v: unknown) => void = () => undefined;
    vi.spyOn(api, 'GET')
      .mockReturnValueOnce(Promise.reject(new TypeError('Failed to fetch')))
      .mockReturnValueOnce(new Promise((r) => (resolve = r)));
    render(<AvailabilityPage grid={DEFAULT_GRID} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Опитай отново' }));
    expect(screen.getByRole('progressbar', { name: 'Зареждане на преподавателите' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    resolve({ data: [{ teacher: 'ДОЦ А', slots: [] }], error: undefined, response: new Response() });
    expect(await screen.findByLabelText('Преподавател')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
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

  it('shows the request number of a failed save (#383)', async () => {
    vi.spyOn(api, 'GET').mockReturnValue(answer([{ teacher: 'ДОЦ А', slots: [] }]));
    vi.spyOn(api, 'PUT').mockResolvedValue({
      error: { title: 'Internal Server Error', status: 500 },
      response: new Response(null, { status: 500, headers: { 'X-Request-Id': '3f2b8c1e-0000-4000-8000-000000000001' } }),
    });
    render(<AvailabilityPage grid={DEFAULT_GRID} />);

    fireEvent.mouseDown(await screen.findByLabelText('Преподавател'));
    fireEvent.click(await within(await screen.findByRole('listbox')).findByText('ДОЦ А'));
    fireEvent.click(screen.getByRole('button', { name: 'Запази' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /^Не е записано\. .* Номер на заявката: 3f2b8c1e-0000-4000-8000-000000000001\.$/,
    );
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

  describe('with unsaved hours (#565)', () => {
    const FREE = 'вторник, 3. час: свободно';
    const PAINTED = 'вторник, 3. час: Невъзможно';
    const cell = (name: string) => screen.getByRole('gridcell', { name });
    const teacher = () => screen.getByLabelText<HTMLInputElement>('Преподавател');
    const press = (name: string) =>
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
    const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    async function pick(name: string) {
      act(() => teacher().focus());
      fireEvent.mouseDown(teacher());
      fireEvent.click(within(await screen.findByRole('listbox')).getByText(name));
    }

    /** ДОЦ А is chosen, with two stored hours; answers the spy of the save. */
    async function open() {
      const slots = [
        { day: 'MONDAY', hour: 1, kind: 'UNWANTED' },
        { day: 'FRIDAY', hour: 2, kind: 'PREFERRED' },
      ];
      vi.spyOn(api, 'GET').mockReturnValue(answer([{ teacher: 'ДОЦ А', slots }, { teacher: 'ГЛ АС Б', slots: [] }]));
      const put = vi
        .spyOn(api, 'PUT')
        .mockImplementation(((_: string, init: { body: unknown }) => answer(init.body)));
      render(<AvailabilityPage grid={DEFAULT_GRID} />);
      await screen.findByLabelText('Преподавател');
      await pick('ДОЦ А');
      return put;
    }

    it('says so, asks before another teacher, and „Остани“ keeps teacher, hours and focus', async () => {
      const put = await open();
      expect(screen.queryByText('Има незаписани промени')).not.toBeInTheDocument();
      fireEvent.mouseDown(cell(FREE));
      expect(screen.getByText('Има незаписани промени')).toBeInTheDocument();

      await pick('ГЛ АС Б');
      expect(screen.getByRole('dialog', { name: 'Има незаписани промени' })).toBeInTheDocument();
      press('Остани');
      await closed();

      expect(teacher()).toHaveValue('ДОЦ А');
      expect(teacher()).toHaveFocus();
      expect(cell(PAINTED)).toBeInTheDocument();
      expect(put).not.toHaveBeenCalled();
    });

    it('takes the focus into the dialog, and Esc stays like „Остани“', async () => {
      await open();
      fireEvent.mouseDown(cell(FREE));
      await pick('ГЛ АС Б');
      const dialog = screen.getByRole('dialog');
      expect(document.activeElement?.contains(dialog)).toBe(true);
      fireEvent.keyDown(dialog, { key: 'Escape' });
      await closed();
      expect(teacher()).toHaveFocus();
      expect(cell(PAINTED)).toBeInTheDocument();
    });

    it('stores the hours with „Запиши“ and then changes the teacher', async () => {
      const put = await open();
      fireEvent.mouseDown(cell(FREE));
      await pick('ГЛ АС Б');
      press('Запиши');
      await closed();

      expect(put).toHaveBeenCalledTimes(1);
      expect(put.mock.calls[0][1]).toMatchObject({ body: { teacher: 'ДОЦ А' } });
      expect(teacher()).toHaveValue('ГЛ АС Б');
      expect(cell(FREE)).toBeInTheDocument();
      expect(screen.getByText('Записано за ДОЦ А.')).toBeInTheDocument();

      await pick('ДОЦ А');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(cell(PAINTED)).toBeInTheDocument();
    });

    it('stays with the hours and the error when „Запиши“ fails', async () => {
      const put = await open();
      put.mockRejectedValue(new TypeError('Failed to fetch'));
      fireEvent.mouseDown(cell(FREE));
      await pick('ГЛ АС Б');
      press('Запиши');
      await closed();

      expect(screen.getByText(/^Не е записано\./)).toBeInTheDocument();
      expect(teacher()).toHaveValue('ДОЦ А');
      expect(cell(PAINTED)).toBeInTheDocument();
      expect(screen.getByText('Има незаписани промени')).toBeInTheDocument();
    });

    it('changes without a request with „Откажи промените“', async () => {
      const put = await open();
      fireEvent.mouseDown(cell(FREE));
      await pick('ГЛ АС Б');
      press('Откажи промените');
      await closed();
      expect(teacher()).toHaveValue('ГЛ АС Б');

      await pick('ДОЦ А');
      expect(cell(FREE)).toBeInTheDocument();
      expect(put).not.toHaveBeenCalled();
    });

    it('counts hours painted and put back, in another order, as unchanged', async () => {
      await open();
      fireEvent.mouseDown(cell(FREE));
      fireEvent.mouseDown(cell('понеделник, 1. час: Нежелано'));
      fireEvent.click(screen.getByRole('button', { name: 'Изчисти' }));
      fireEvent.mouseDown(cell(PAINTED));
      expect(screen.getByText('Има незаписани промени')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Нежелано' }));
      fireEvent.mouseDown(cell('понеделник, 1. час: Невъзможно'));
      expect(screen.queryByText('Има незаписани промени')).not.toBeInTheDocument();

      await pick('ГЛ АС Б');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(teacher()).toHaveValue('ГЛ АС Б');
    });

    it('lets the browser ask when the tab is closed, only while hours are unsaved', async () => {
      await open();
      const close = () => globalThis.dispatchEvent(new Event('beforeunload', { cancelable: true }));
      expect(close()).toBe(true);
      fireEvent.mouseDown(cell(FREE));
      expect(close()).toBe(false);
      const removed = vi.spyOn(globalThis, 'removeEventListener');
      fireEvent.click(screen.getByRole('button', { name: 'Запази' }));
      await screen.findByText('Записано.');
      // An effect takes the question back, which may run after the text is in the page.
      await waitFor(() => expect(removed).toHaveBeenCalledWith('beforeunload', expect.any(Function)));
      expect(close()).toBe(true);
    });
  });
});
