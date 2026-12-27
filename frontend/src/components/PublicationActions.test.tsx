import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, type TimetableStatus } from '../api/client';
import { PublicationActions } from './PublicationActions';

const DRAFT = '11111111-1111-1111-1111-111111111111';

const draft = {
  id: DRAFT,
  datasetId: '22222222-2222-2222-2222-222222222222',
  status: 'SOLVED',
  createdAt: '2026-12-02T10:00:00Z',
  publication: 'DRAFT',
} as TimetableStatus;

function answer(data: unknown) {
  return Promise.resolve({ data, error: undefined, response: new Response() }) as never;
}
function failure(status: number) {
  return Promise.resolve({ data: undefined, error: { detail: 'boom' }, response: new Response(null, { status }) }) as never;
}

function mockApi(changes: 'ok' | 'fail' = 'ok') {
  const get = vi.spyOn(api, 'GET').mockImplementation(((path: string) => {
    if (path.endsWith('/changes')) {
      return changes === 'fail'
        ? failure(500)
        : answer({ timetableId: DRAFT, against: 'a', changed: 12, teachers: 5, groups: 7, byTeacher: [], byGroup: [], lines: [] });
    }
    return answer({ id: 'a', createdAt: '2026-12-01T10:00:00Z' });
  }) as never);
  const post = vi.spyOn(api, 'POST').mockImplementation((() => answer({ ...draft, publication: 'PUBLISHED' })) as never);
  return { get, post };
}

const changeCalls = (get: ReturnType<typeof mockApi>['get']) =>
  (get.mock.calls as unknown[][]).filter((call) => String(call[0]).endsWith('/changes'));

afterEach(() => vi.restoreAllMocks());

describe('PublicationActions', () => {
  it('asks for the changes only when the publish confirmation opens', async () => {
    const { get } = mockApi();
    render(<PublicationActions run={draft} canPublish onChanged={() => {}} />);
    expect(changeCalls(get)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Публикувай' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('12 занятия се променят за 5 преподаватели и 7 групи.')).toBeInTheDocument();
    expect(changeCalls(get)).toHaveLength(1);
  });

  it('publishes while the changes are still loading', async () => {
    const { post } = mockApi();
    vi.mocked(api.GET).mockImplementation((() => new Promise(() => {})) as never);
    const onChanged = vi.fn();
    render(<PublicationActions run={draft} canPublish onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: 'Публикувай' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Изчисляване на промените')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Публикувай' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(post).toHaveBeenCalledWith('/api/timetables/{timetableId}/publish', { params: { path: { timetableId: DRAFT } } });
  });

  it('shows a warning when the changes fail and still publishes', async () => {
    const { post } = mockApi('fail');
    const onChanged = vi.fn();
    render(<PublicationActions run={draft} canPublish onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: 'Публикувай' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/Промените не можаха да бъдат изчислени/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Публикувай' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('does not publish when the dialog is cancelled', async () => {
    const { post } = mockApi();
    const onChanged = vi.fn();
    render(<PublicationActions run={draft} canPublish onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: 'Публикувай' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByTestId('change-summary');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Назад' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(post).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('can be closed with Escape and keeps the line as plain text in the dialog', async () => {
    const { post } = mockApi();
    render(<PublicationActions run={draft} canPublish onChanged={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Публикувай' }));
    const dialog = await screen.findByRole('dialog');
    const line = await within(dialog).findByText('12 занятия се променят за 5 преподаватели и 7 групи.');
    expect(line.closest('[aria-hidden="true"]')).toBeNull();
    expect(dialog).toContainElement(line);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(post).not.toHaveBeenCalled();
  });

  it('sends no request for runs that are not drafts', async () => {
    const { get } = mockApi();
    render(
      <PublicationActions
        run={{ ...draft, publication: 'PUBLISHED', publishedAt: '2026-12-03T10:00:00Z' }}
        canPublish
        onChanged={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Отмени публикуването' }));
    await screen.findByRole('dialog');
    expect(screen.queryByTestId('change-summary')).not.toBeInTheDocument();
    expect(get).not.toHaveBeenCalled();
  });

  it('sends no request for an exam schedule', async () => {
    const { get } = mockApi();
    render(<PublicationActions exam run={draft} canPublish onChanged={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Публикувай' }));
    await screen.findByRole('dialog');
    expect(get).not.toHaveBeenCalled();
  });
});
