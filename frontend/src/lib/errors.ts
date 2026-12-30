import { ApiError } from '../api/client';
import { withReadableDates } from './format';

export const NO_CONNECTION = 'Няма връзка със сървъра. Проверете мрежата и опитайте отново.';

const NUMBER_LABEL = ' Номер на заявката: ';

/**
 * The text with the request number of the failed call behind it, so that whoever reports the failure
 * names its log lines (#383); unchanged when the answer had none. A reason of the server may end
 * without a full stop, so it gets one before the number.
 */
export function withRequestNumber(text: string, e: unknown): string {
  if (!(e instanceof ApiError) || !e.requestId) return text;
  return `${text}${/[.!?…]$/.test(text) ? '' : '.'}${NUMBER_LABEL}${e.requestId}.`;
}

/** A Bulgarian message for a failed request; a Bulgarian reason of the server is added, any other text is not (D8.2). */
export function failure(action: string, e: unknown): string {
  const detail = e instanceof Error ? e.message : String(e);
  const reason = /[а-я]/i.test(detail) ? detail : 'Сървърът не отговаря или върна грешка; опитайте отново.';
  return withRequestNumber(`${action} ${reason}`, e);
}

/**
 * For calls that repeat by themselves: the message on the screen stays while only the request number
 * is new. Otherwise it would change every few seconds, while the user copies it or a screen reader
 * reads it.
 */
export function keepNumber(shown: string | undefined, next: string | undefined): string | undefined {
  const sentence = (text: string | undefined) => text?.split(NUMBER_LABEL)[0];
  return shown?.includes(NUMBER_LABEL) && sentence(shown) === sentence(next) ? shown : next;
}

/**
 * The reason the server gives in its answer, for calls whose problem details are written in Bulgarian
 * for the reader; the general sentence of `describeError` when the answer carries none.
 */
export function describeDetail(e: unknown): string {
  return e instanceof ApiError && !e.message.startsWith('HTTP ') ? withRequestNumber(e.message, e) : describeError(e);
}

/** Whether a reason of the server is Bulgarian throughout: names of fields may be Latin, an English phrase may not. */
export function isBulgarian(text: string): boolean {
  return /[а-я]/i.test(text) && !/[a-z]{2,} [a-z]{2,}/i.test(text);
}

/**
 * A Bulgarian sentence for a failed call, without codes (design D8.2), and the number of the request. The server's problem details
 * are not shown, since some are in English or name internal values; the HTTP status decides the
 * sentence, a caller gives its own for a status it knows, and anything else counts as no connection
 * (a failed `fetch` rejects with a TypeError such as "Failed to fetch").
 */
export function describeError(e: unknown, byStatus: Partial<Record<number, string>> = {}): string {
  return e instanceof ApiError ? withRequestNumber(sentenceFor(e, byStatus), e) : NO_CONNECTION;
}

function sentenceFor(e: ApiError, byStatus: Partial<Record<number, string>>): string {
  const own = byStatus[e.status];
  if (own) return own;
  if (e.status === 401) return 'Сесията изтече. Влезте отново.';
  if (e.status === 403) return 'Нямате право за това действие. Влезте с профил, който го има.';
  if (e.status === 404) return 'Не е намерено. Обновете страницата.';
  if (e.status >= 500) return 'Сървърът не успя да изпълни заявката. Опитайте отново по-късно.';
  return 'Заявката не беше приета. Обновете страницата и опитайте отново.';
}

/**
 * The reason of a refused call (400, 404, 409) as the server wrote it, without its ids (design D8.2); the general
 * sentence of `describeError`, with the caller's own by status, when the call failed in another way or the reason is
 * not Bulgarian.
 */
export function describeRefusal(e: unknown, byStatus: Partial<Record<number, string>> = {}): string {
  if (!(e instanceof ApiError) || ![400, 404, 409].includes(e.status) || !isBulgarian(e.message)) {
    return describeError(e, byStatus);
  }
  const reason = withReadableDates(e.message.replace(/ [0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, ''));
  return withRequestNumber(e.status === 404 ? `${reason}. Обновете страницата.` : reason, e);
}
