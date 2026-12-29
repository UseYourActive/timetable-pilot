import createClient, { type Middleware } from 'openapi-fetch';
import { useSyncExternalStore } from 'react';
import type { components, paths } from '../api/auth';
import { api } from '../api/client';

/** Typed client of the authentication service, generated from timetable-auth/src/main/openapi/auth.yaml. */
export const authApi = createClient<paths>({ baseUrl: '' });

export type Role = components['schemas']['Role'];

/**
 * What the client knows about the user (ADR 0010). The access token lives in memory only; the
 * refresh token is the HttpOnly cookie that page scripts never see.
 */
export interface SessionState {
  /** `loading` while the first renewal after a page load is under way. */
  status: 'loading' | 'visitor' | 'signed-in' | 'expired';
  username?: string;
  roles: Role[];
}

/** Renew this many seconds before the access token runs out. */
const RENEW_BEFORE = 30;

let token: string | undefined;
let state: SessionState = { status: 'loading', roles: [] };
let timer: ReturnType<typeof setTimeout> | undefined;
let renewing: Promise<boolean> | undefined;
const listeners = new Set<() => void>();

function setState(next: SessionState) {
  state = next;
  listeners.forEach((l) => l());
}

export function getSession(): SessionState {
  return state;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The session for components; re-renders when it changes. */
export function useSession(): SessionState {
  return useSyncExternalStore(subscribe, getSession);
}

/** True for the roles that may plan, publish and cancel. */
export function isStaff(session: SessionState): boolean {
  return session.status === 'signed-in' && session.roles.some((r) => r === 'staff' || r === 'admin');
}

/** The user name from the token (`preferred_username`), for the header; undefined when unreadable. */
function usernameOf(accessToken: string): string | undefined {
  try {
    const part = accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(part)) as { preferred_username?: unknown };
    return typeof claims.preferred_username === 'string' ? claims.preferred_username : undefined;
  } catch {
    return undefined;
  }
}

function start(session: components['schemas']['Session'], username?: string) {
  token = session.accessToken;
  setState({ status: 'signed-in', username: username ?? usernameOf(session.accessToken), roles: session.roles });
  clearTimeout(timer);
  const delay = Math.max(session.expiresIn - RENEW_BEFORE, 5) * 1000;
  timer = setTimeout(() => void renew(), delay);
}

function end(status: 'visitor' | 'expired') {
  token = undefined;
  clearTimeout(timer);
  timer = undefined;
  setState({ status, roles: [] });
}

/** Why a login failed, with the sentence the user reads. */
export class LoginError extends Error {
  constructor(
    readonly kind: 'credentials' | 'locked' | 'connection',
    message: string,
  ) {
    super(message);
  }
}

export async function login(username: string, password: string): Promise<void> {
  let result;
  try {
    result = await authApi.POST('/auth/login', { body: { username, password } });
  } catch {
    throw new LoginError('connection', 'Няма връзка със сървъра. Проверете мрежата и опитайте отново.');
  }
  if (result.data) {
    start(result.data, username);
    return;
  }
  const status = result.response.status;
  if (status === 401 || status === 400) {
    throw new LoginError('credentials', 'Грешно потребителско име или парола.');
  }
  if (status === 429) {
    const seconds = Number(result.response.headers.get('Retry-After'));
    const minutes = Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds / 60) : 15;
    throw new LoginError(
      'locked',
      `Твърде много неуспешни опити. Опитайте отново след ${minutes} ${minutes === 1 ? 'минута' : 'минути'}.`,
    );
  }
  throw new LoginError('connection', 'Услугата за вход не отговаря. Опитайте отново по-късно.');
}

/**
 * Renews the access token with the refresh cookie. Called after a page load, before the token runs
 * out and after a refused call. A session that has ended becomes `expired` (or `visitor` when there
 * was none), so the client asks for a new login.
 */
export function renew(): Promise<boolean> {
  renewing ??= (async () => {
    const before = state.status;
    try {
      const result = await authApi.POST('/auth/refresh');
      if (result.data) {
        start(result.data, state.username);
        return true;
      }
      end(before === 'signed-in' ? 'expired' : 'visitor');
      return false;
    } catch {
      // No connection: keep a running session and try again shortly; a page load stays a visitor.
      if (before === 'signed-in') {
        clearTimeout(timer);
        timer = setTimeout(() => void renew(), 10_000);
      } else {
        end('visitor');
      }
      return false;
    } finally {
      renewing = undefined;
    }
  })();
  return renewing;
}

export async function logout(): Promise<void> {
  end('visitor');
  try {
    await authApi.POST('/auth/logout');
  } catch {
    // The cookie is cleared by the server; without a connection the token in memory is gone anyway.
  }
}

/** Visitor again without asking the server, e.g. "continue without login" after an expired session. */
export function continueAsVisitor() {
  end('visitor');
}

/** Sends the token with every call of the server and notices when the server refuses it. */
const bearer: Middleware = {
  onRequest({ request }) {
    if (token) request.headers.set('Authorization', `Bearer ${token}`);
    return request;
  },
  async onResponse({ request, response }) {
    if (response.status === 401 && request.headers.has('Authorization') && state.status === 'signed-in') {
      await renew();
    }
    return response;
  },
};
api.use(bearer);

/**
 * Reads something, and once more when the server refused the token but the session could be renewed: the
 * middleware renews it without repeating the call, and a session that goes on has not ended (#570).
 */
export async function readRenewed<T extends { response: Response }>(read: () => Promise<T>): Promise<T> {
  const before = state;
  const first = await read();
  // Every renewal sets a new state; without one, asking again would only be refused again.
  return first.response.status === 401 && state !== before && state.status === 'signed-in' ? read() : first;
}

/** For tests: forget everything. */
export function resetSession(status: SessionState['status'] = 'loading') {
  token = undefined;
  clearTimeout(timer);
  timer = undefined;
  renewing = undefined;
  state = { status, roles: [] };
}
