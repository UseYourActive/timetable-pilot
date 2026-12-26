import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/client';
import { describeError, NO_CONNECTION } from './errors';

describe('describeError', () => {
  it('says there is no connection when fetch itself failed', () => {
    expect(describeError(new TypeError('Failed to fetch'))).toBe(NO_CONNECTION);
  });

  it('gives a Bulgarian sentence for a server error without detail', () => {
    expect(describeError(new ApiError('HTTP 500', 500))).toBe(
      'Сървърът не успя да изпълни заявката. Опитайте отново по-късно.',
    );
  });

  it('prefers the sentence given for a status', () => {
    expect(describeError(new ApiError('Conflict', 409), { 409: 'Друго състояние.' })).toBe('Друго състояние.');
    expect(describeError(new ApiError('Forbidden', 403))).toBe('Нямате право за това действие.');
  });
});
