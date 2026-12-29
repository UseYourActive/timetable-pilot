import { ApiError } from '../api/client';

export const NO_CONNECTION = 'Няма връзка със сървъра. Проверете мрежата и опитайте отново.';

/**
 * The reason the server gives in its answer, for calls whose problem details are written in Bulgarian
 * for the reader; the general sentence of `describeError` when the answer carries none.
 */
export function describeDetail(e: unknown): string {
  return e instanceof ApiError && !e.message.startsWith('HTTP ') ? e.message : describeError(e);
}

/**
 * A Bulgarian sentence for a failed call, without codes (design D8.2). The server's problem details
 * are not shown, since some are in English or name internal values; the HTTP status decides the
 * sentence, a caller gives its own for a status it knows, and anything else counts as no connection
 * (a failed `fetch` rejects with a TypeError such as "Failed to fetch").
 */
export function describeError(e: unknown, byStatus: Partial<Record<number, string>> = {}): string {
  if (!(e instanceof ApiError)) return NO_CONNECTION;
  const own = byStatus[e.status];
  if (own) return own;
  if (e.status === 401) return 'Сесията изтече. Влезте отново.';
  if (e.status === 403) return 'Нямате право за това действие. Влезте с профил, който го има.';
  if (e.status === 404) return 'Не е намерено. Обновете страницата.';
  if (e.status >= 500) return 'Сървърът не успя да изпълни заявката. Опитайте отново по-късно.';
  return 'Заявката не беше приета. Обновете страницата и опитайте отново.';
}
