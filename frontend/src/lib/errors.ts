import { ApiError } from '../api/client';

export const NO_CONNECTION = 'Няма връзка със сървъра. Проверете мрежата и опитайте отново.';

/**
 * A Bulgarian sentence for a failed call. The server's problem details are not shown, since they
 * are in English; the HTTP status decides the sentence, and anything else counts as no connection
 * (a failed `fetch` rejects with a TypeError such as "Failed to fetch").
 */
export function describeError(e: unknown, byStatus: Partial<Record<number, string>> = {}): string {
  if (!(e instanceof ApiError)) return NO_CONNECTION;
  const own = byStatus[e.status];
  if (own) return own;
  if (e.status === 401) return 'Сесията изтече. Влезте отново.';
  if (e.status === 403) return 'Нямате право за това действие.';
  if (e.status === 404) return 'Не е намерено. Обновете страницата.';
  if (e.status >= 500) return 'Сървърът не успя да изпълни заявката. Опитайте отново по-късно.';
  return `Заявката не беше приета (код ${e.status}). Обновете страницата и опитайте отново.`;
}
