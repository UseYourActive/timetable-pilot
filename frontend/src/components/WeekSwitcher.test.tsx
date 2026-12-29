import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { WeekSwitcher } from './WeekSwitcher';

function Switcher({ start }: { start: number }) {
  const [week, setWeek] = useState(start);
  const [wholeTerm, setWholeTerm] = useState(false);
  return (
    <WeekSwitcher
      term={{ termStartDate: '2026-09-14', teachingWeeks: 15 }}
      week={week}
      wholeTerm={wholeTerm}
      onWeek={setWeek}
      onWholeTerm={setWholeTerm}
    />
  );
}
const previous = () => screen.getByRole('button', { name: 'Предишна седмица' });
const next = () => screen.getByRole('button', { name: 'Следваща седмица' });
const toggle = () => screen.getByRole('switch', { name: 'Цял семестър' });

describe('WeekSwitcher', () => {
  it('names the week and goes one week on and back', () => {
    render(<Switcher start={5} />);
    expect(screen.getByText('Седмица 5 (нечетна) · 12.10–18.10.2026')).toBeInTheDocument();
    fireEvent.click(next());
    expect(screen.getByText('Седмица 6 (четна) · 19.10–25.10.2026')).toBeInTheDocument();
    fireEvent.click(previous());
    expect(screen.getByText('Седмица 5 (нечетна) · 12.10–18.10.2026')).toBeInTheDocument();
  });

  it('stops at the first and at the last week', () => {
    render(<Switcher start={2} />);
    expect(previous()).toBeEnabled();
    fireEvent.click(previous());
    expect(screen.getByText(/^Седмица 1 /)).toBeInTheDocument();
    expect(previous()).toBeDisabled();
    expect(next()).toBeEnabled();
    for (let week = 1; week < 15; week++) fireEvent.click(next());
    expect(screen.getByText(/^Седмица 15 /)).toBeInTheDocument();
    expect(next()).toBeDisabled();
    expect(previous()).toBeEnabled();
  });

  it('keeps its place with disabled controls while the term loads', () => {
    render(<WeekSwitcher wholeTerm={false} onWeek={() => undefined} onWholeTerm={() => undefined} />);
    expect(screen.getByRole('region', { name: 'Учебна седмица' })).toHaveAttribute('aria-busy', 'true');
    expect(previous()).toBeDisabled();
    expect(next()).toBeDisabled();
    expect(toggle()).toBeDisabled();
    expect(screen.queryByText(/Седмица \d/)).not.toBeInTheDocument();
  });

  it('shows no week with the whole term, and the same week after it', () => {
    render(<Switcher start={5} />);
    expect(toggle()).not.toBeChecked();
    fireEvent.click(toggle());
    expect(toggle()).toBeChecked();
    expect(screen.queryByText(/^Седмица 5 /)).not.toBeInTheDocument();
    expect(previous()).toBeDisabled();
    expect(next()).toBeDisabled();
    fireEvent.click(toggle());
    expect(screen.getByText(/^Седмица 5 /)).toBeInTheDocument();
  });
});
