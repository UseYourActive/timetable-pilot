import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { SecondsField } from './SecondsField';

const RANGE = 'Въведете цяло число от 1 до 3600.';

/** A page that shows what the field gives it. */
function Page({ start = 60 }: { start?: number }) {
  const [seconds, setSeconds] = useState<number | undefined>(start);
  return (
    <>
      <SecondsField value={seconds} onChange={setSeconds} />
      <p>Стойност: {seconds ?? 'няма'}</p>
    </>
  );
}

const field = () => screen.getByRole('spinbutton', { name: 'Време (секунди)' });
const type = (value: string) => fireEvent.change(field(), { target: { value } });

describe('SecondsField', () => {
  it('shows the value of the page without an error', () => {
    render(<Page />);
    expect(field()).toHaveValue(60);
    expect(field()).toBeValid();
    expect(screen.queryByText(RANGE)).not.toBeInTheDocument();
  });

  it('stays empty when emptied, explains the range and gives the page nothing', () => {
    render(<Page />);
    type('');
    expect(field()).toHaveValue(null);
    expect(field()).toBeInvalid();
    expect(field()).toHaveAccessibleDescription(RANGE);
    expect(screen.getByText('Стойност: няма')).toBeInTheDocument();
  });

  it('takes the number typed after emptying and drops the error', () => {
    render(<Page />);
    type('');
    type('30');
    expect(field()).toHaveValue(30);
    expect(field()).toBeValid();
    expect(screen.queryByText(RANGE)).not.toBeInTheDocument();
    expect(screen.getByText('Стойност: 30')).toBeInTheDocument();
  });

  it.each(['0', '3601', '1.5', '-5'])('keeps %s as typed, with the error and no value', (text) => {
    render(<Page />);
    type(text);
    expect(field()).toHaveValue(Number(text));
    expect(field()).toBeInvalid();
    expect(field()).toHaveAccessibleDescription(RANGE);
    expect(screen.getByText('Стойност: няма')).toBeInTheDocument();
  });

  it.each(['1', '3600'])('accepts the limit %s', (text) => {
    render(<Page />);
    type(text);
    expect(field()).toBeValid();
    expect(screen.getByText(`Стойност: ${text}`)).toBeInTheDocument();
  });
});
