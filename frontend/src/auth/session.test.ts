import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi, getSession, isStaff, login, renew, resetSession } from './session';

function session(roles: string[], expiresIn = 300) {
  return Promise.resolve({
    data: { accessToken: 'a.b.c', expiresIn, roles },
    error: undefined,
    response: new Response(),
  }) as never;
}
const refused = () =>
  Promise.resolve({ data: undefined, error: { title: 'x', status: 401 }, response: new Response(null, { status: 401 }) }) as never;

describe('session', () => {
  beforeEach(() => resetSession('visitor'));
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renews the token in the background before it runs out', async () => {
    vi.useFakeTimers();
    const post = vi.spyOn(authApi, 'POST').mockReturnValue(session(['staff'], 60));
    await login('planner', 'secret');
    expect(post).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(29_000);
    expect(post).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(post).toHaveBeenLastCalledWith('/auth/refresh');
    expect(getSession()).toMatchObject({ status: 'signed-in', username: 'planner' });
  });

  it('marks a session the server ended as expired, and a page load without one as visitor', async () => {
    vi.spyOn(authApi, 'POST').mockReturnValueOnce(session(['staff'])).mockReturnValue(refused());
    await login('planner', 'secret');
    await renew();
    expect(getSession().status).toBe('expired');

    resetSession('loading');
    await renew();
    expect(getSession().status).toBe('visitor');
  });

  it('lets only staff and admin plan and publish', async () => {
    vi.spyOn(authApi, 'POST').mockReturnValueOnce(session([])).mockReturnValueOnce(session(['admin']));
    await login('reader', 'secret');
    expect(isStaff(getSession())).toBe(false);
    await login('boss', 'secret');
    expect(isStaff(getSession())).toBe(true);
    expect(isStaff({ status: 'visitor', roles: [] })).toBe(false);
  });
});
