import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import { ChangeSummary, changeSentence } from './ChangeSummary';

const DRAFT = '11111111-1111-1111-1111-111111111111';
const SOURCE = '33333333-3333-3333-3333-333333333333';
const CREATED = '2026-12-01T10:00:00Z';

function answer(data: unknown) {
  return Promise.resolve({ data, error: undefined, response: new Response() }) as never;
}
function failure(status: number) {
  return Promise.resolve({ data: undefined, error: { detail: 'boom' }, response: new Response(null, { status }) }) as never;
}
function totals(changed: number, teachers: number, groups: number, against: string | undefined = SOURCE) {
  return { timetableId: DRAFT, against, changed, teachers, groups, byTeacher: [], byGroup: [], lines: [] };
}

/** Answers the changes call with `changes` and the other timetable with its creation time. */
function mockGet(changes: unknown) {
  return vi.spyOn(api, 'GET').mockImplementation(((path: string) => {
    if (path.endsWith('/changes')) return changes === 'fail' ? failure(500) : answer(changes);
    return answer({ id: SOURCE, createdAt: CREATED });
  }) as never);
}

afterEach(() => vi.restoreAllMocks());

describe('ChangeSummary', () => {
  it('shows the totals of the server and the time of the timetable it replaces', async () => {
    const get = mockGet(totals(12, 5, 7));
    render(<ChangeSummary timetableId={DRAFT} />);
    expect(screen.getByLabelText('Изчисляване на промените')).toBeInTheDocument();
    expect(await screen.findByText('12 занятия се променят за 5 преподаватели и 7 групи.')).toBeInTheDocument();
    expect(
      screen.getByText(`Сравнено с разписа, създаден на ${new Date(CREATED).toLocaleString('bg-BG')}`),
    ).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/api/timetables/{timetableId}/changes', {
      params: { path: { timetableId: DRAFT } },
    });
  });

  it('says that no class changes', async () => {
    mockGet(totals(0, 0, 0));
    render(<ChangeSummary timetableId={DRAFT} />);
    expect(await screen.findByText('Нито едно занятие не се променя.')).toBeInTheDocument();
  });

  it('says this is the first published timetable and shows no numbers', async () => {
    const { against: _none, ...first } = totals(0, 0, 0);
    const get = mockGet(first);
    render(<ChangeSummary timetableId={DRAFT} />);
    const line = await screen.findByTestId('change-summary');
    expect(line).toHaveTextContent('Това е първият публикуван разпис от тези данни');
    expect(line.textContent).not.toMatch(/\d/);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('warns when the request fails', async () => {
    mockGet('fail');
    render(<ChangeSummary timetableId={DRAFT} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Промените не можаха да бъдат изчислени');
  });

  it('uses the singular for one class, one teacher and one group', async () => {
    mockGet(totals(1, 1, 1));
    render(<ChangeSummary timetableId={DRAFT} />);
    expect(await screen.findByText('1 занятие се променя за 1 преподавател и 1 група.')).toBeInTheDocument();
  });

  it('mixes singular and plural forms', () => {
    expect(changeSentence({ changed: 3, teachers: 1, groups: 2 })).toBe('3 занятия се променят за 1 преподавател и 2 групи.');
    expect(changeSentence({ changed: 2, teachers: 2, groups: 1 })).toBe('2 занятия се променят за 2 преподаватели и 1 група.');
  });

  it('shows the progress for another timetable until its own answer comes, also when the first answers late', async () => {
    const OTHER = '44444444-4444-4444-4444-444444444444';
    const release: Record<string, (changed: number) => void> = {};
    vi.spyOn(api, 'GET').mockImplementation(((path: string, init: { params: { path: { timetableId: string } } }) =>
      path.endsWith('/changes')
        ? new Promise((resolve) => {
            release[init.params.path.timetableId] = (changed) =>
              resolve({ data: totals(changed, 5, 7), error: undefined, response: new Response() });
          })
        : answer({ id: SOURCE, createdAt: CREATED })) as never);
    const answerFor = (id: string, changed: number) =>
      act(async () => {
        release[id](changed);
        await new Promise((r) => setTimeout(r));
      });
    const { rerender } = render(<ChangeSummary timetableId={DRAFT} />);
    rerender(<ChangeSummary timetableId={OTHER} />);
    await answerFor(DRAFT, 12);
    expect(screen.getByText('Изчисляване на промените…')).toBeInTheDocument();
    expect(screen.queryByTestId('change-summary')).not.toBeInTheDocument();
    await answerFor(OTHER, 3);
    expect(screen.getByText(/^3 занятия се променят/)).toBeInTheDocument();

    // An answer already shown goes away with its timetable, too.
    rerender(<ChangeSummary timetableId={DRAFT} />);
    expect(screen.getByText('Изчисляване на промените…')).toBeInTheDocument();
    expect(screen.queryByTestId('change-summary')).not.toBeInTheDocument();
  });
});
