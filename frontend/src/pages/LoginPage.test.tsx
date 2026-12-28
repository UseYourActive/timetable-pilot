import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi, getSession, resetSession } from '../auth/session';
import { LoginPage } from './LoginPage';

function failure(status: number, headers: Record<string, string> = {}) {
  return Promise.resolve({
    data: undefined,
    error: { title: 'error', status },
    response: new Response(null, { status, headers }),
  }) as never;
}

function fill(username: string, password: string) {
  fireEvent.change(screen.getByLabelText(/Потребителско име/), { target: { value: username } });
  fireEvent.change(screen.getByLabelText(/Парола/), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Вход' }));
}

describe('LoginPage', () => {
  beforeEach(() => resetSession('visitor'));
  afterEach(() => vi.restoreAllMocks());

  it('keeps the button disabled until both fields are filled', () => {
    render(<LoginPage onLoggedIn={vi.fn()} onCancel={vi.fn()} />);
    const button = screen.getByRole('button', { name: 'Вход' });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Потребителско име/), { target: { value: 'planner' } });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Парола/), { target: { value: 'x' } });
    expect(button).toBeEnabled();
  });

  it('says that the user name or password is wrong and clears the password', async () => {
    vi.spyOn(authApi, 'POST').mockReturnValue(failure(401));
    const onLoggedIn = vi.fn();
    render(<LoginPage onLoggedIn={onLoggedIn} onCancel={vi.fn()} />);
    fill('planner', 'wrong');

    const error = await screen.findByText('Грешно потребителско име или парола.');
    // Under the button that caused it (design D8.1).
    expect(screen.getByRole('button', { name: 'Вход' }).compareDocumentPosition(error)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByLabelText(/Парола/)).toHaveValue('');
    expect(onLoggedIn).not.toHaveBeenCalled();
    expect(getSession().status).toBe('visitor');
  });

  it('says when there is no connection', async () => {
    vi.spyOn(authApi, 'POST').mockRejectedValue(new TypeError('Failed to fetch'));
    render(<LoginPage onLoggedIn={vi.fn()} onCancel={vi.fn()} />);
    fill('planner', 'secret');
    expect(
      await screen.findByText('Няма връзка със сървъра. Проверете мрежата и опитайте отново.'),
    ).toBeInTheDocument();
  });

  it('says how long to wait after too many failed logins', async () => {
    vi.spyOn(authApi, 'POST').mockReturnValue(failure(429, { 'Retry-After': '600' }));
    render(<LoginPage onLoggedIn={vi.fn()} onCancel={vi.fn()} />);
    fill('planner', 'secret');
    expect(await screen.findByText('Твърде много неуспешни опити. Опитайте отново след 10 минути.')).toBeInTheDocument();
  });

  it('logs in with the trimmed user name and keeps the roles', async () => {
    const post = vi.spyOn(authApi, 'POST').mockReturnValue(
      Promise.resolve({
        data: { accessToken: 'a.b.c', expiresIn: 300, roles: ['staff'] },
        error: undefined,
        response: new Response(),
      }) as never,
    );
    const onLoggedIn = vi.fn();
    render(<LoginPage onLoggedIn={onLoggedIn} onCancel={vi.fn()} />);
    fill(' planner ', 'secret');

    await waitFor(() => expect(onLoggedIn).toHaveBeenCalled());
    expect(post).toHaveBeenCalledWith('/auth/login', { body: { username: 'planner', password: 'secret' } });
    expect(getSession()).toMatchObject({ status: 'signed-in', username: 'planner', roles: ['staff'] });
  });

  it('tells that the session expired and leads back to the published timetables', () => {
    const onCancel = vi.fn();
    render(<LoginPage expired onLoggedIn={vi.fn()} onCancel={onCancel} />);
    expect(screen.getByText('Сесията изтече. Влезте отново, за да продължите.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Към публикуваните разписи' }));
    expect(onCancel).toHaveBeenCalled();
  });
});
