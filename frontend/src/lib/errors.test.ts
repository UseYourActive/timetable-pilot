import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/client';
import { describeDetail, describeError, isBulgarian, keepNumber, NO_CONNECTION, withRequestNumber } from './errors';

describe('describeError', () => {
  it('says there is no connection when fetch itself failed', () => {
    expect(describeError(new TypeError('Failed to fetch'))).toBe(NO_CONNECTION);
  });

  it('gives a Bulgarian sentence for a server error without detail', () => {
    expect(describeError(new ApiError('HTTP 500', 500))).toBe(
      'Сървърът не успя да изпълни заявката. Опитайте отново по-късно.',
    );
  });

  it('says what to do for any other refusal, without the HTTP code (design D8.2)', () => {
    expect(describeError(new ApiError('Conflict', 409))).toBe(
      'Заявката не беше приета. Обновете страницата и опитайте отново.',
    );
  });

  it('prefers the sentence given for a status', () => {
    expect(describeError(new ApiError('Conflict', 409), { 409: 'Друго състояние.' })).toBe('Друго състояние.');
    expect(describeError(new ApiError('Forbidden', 403))).toBe(
      'Нямате право за това действие. Влезте с профил, който го има.',
    );
  });
});

describe('describeDetail', () => {
  it('gives the reason of the server, and the general sentence when there is none', () => {
    expect(describeDetail(new ApiError('Графикът още се изчислява', 409))).toBe('Графикът още се изчислява');
    expect(describeDetail(new ApiError('HTTP 401', 401))).toBe('Сесията изтече. Влезте отново.');
    expect(describeDetail(new TypeError('Failed to fetch'))).toBe(NO_CONNECTION);
  });
});

describe('request number (#383)', () => {
  const NUMBER = '3f2b8c1e-0000-4000-8000-000000000001';
  const SERVER_FAILED = 'Сървърът не успя да изпълни заявката. Опитайте отново по-късно.';

  it('follows the sentence of the status', () => {
    expect(describeError(new ApiError('HTTP 500', 500, NUMBER))).toBe(`${SERVER_FAILED} Номер на заявката: ${NUMBER}.`);
    expect(describeError(new ApiError('HTTP 500', 500))).toBe(SERVER_FAILED);
  });

  it('follows the sentence a caller gives for a status', () => {
    expect(describeError(new ApiError('Conflict', 409, NUMBER), { 409: 'Друго състояние.' })).toBe(
      `Друго състояние. Номер на заявката: ${NUMBER}.`,
    );
  });

  it('follows the reason of the server, which gets a full stop when it has none', () => {
    expect(describeDetail(new ApiError('Графикът още се изчислява', 409, NUMBER))).toBe(
      `Графикът още се изчислява. Номер на заявката: ${NUMBER}.`,
    );
  });

  it('is left out without an answer of the server', () => {
    expect(describeError(new TypeError('Failed to fetch'))).toBe(NO_CONNECTION);
    expect(withRequestNumber('Не е записано.', new TypeError('Failed to fetch'))).toBe('Не е записано.');
    expect(withRequestNumber('Не е записано', new ApiError('HTTP 500', 500))).toBe('Не е записано');
  });

  it('stays the first one while a repeated call fails in the same way', () => {
    const first = describeError(new ApiError('HTTP 500', 500, NUMBER));
    const again = describeError(new ApiError('HTTP 500', 500, 'another-number'));
    expect(keepNumber(first, again)).toBe(first);
    expect(keepNumber(first, NO_CONNECTION)).toBe(NO_CONNECTION);
    expect(keepNumber(first, undefined)).toBeUndefined();
    expect(keepNumber(undefined, again)).toBe(again);
    expect(keepNumber(SERVER_FAILED, again)).toBe(again);
  });
});

describe('isBulgarian', () => {
  it('accepts a Bulgarian reason, also with the name of a field', () => {
    expect(isBulgarian('session.lastDay е преди session.firstDay')).toBe(true);
    expect(isBulgarian('Твърде дълъг период „Изпитна сесия“')).toBe(true);
  });

  it('refuses an English reason, also behind Bulgarian words', () => {
    expect(isBulgarian('The session has no exam day')).toBe(false);
    expect(isBulgarian('Грешно поле exams[0].students: Numeric value (1) out of range of int')).toBe(false);
  });
});
