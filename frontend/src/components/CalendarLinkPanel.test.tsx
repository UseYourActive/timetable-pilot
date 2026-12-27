import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CalendarLinkPanel, calendarAddress } from './CalendarLinkPanel';

const link = { key: 'group-abc', name: 'СИТ, 2 курс, група 1', kind: 'GROUP' as const, url: '/api/calendars/group-abc' };

describe('CalendarLinkPanel', () => {
  it('makes the relative address of the server a full one', () => {
    expect(calendarAddress(link, 'https://raspis.tu-varna.bg')).toBe('https://raspis.tu-varna.bg/api/calendars/group-abc');
  });

  it('shows the address and a subscribe link for calendar programs', () => {
    render(<CalendarLinkPanel link={link} />);
    expect(screen.getByLabelText('Адрес на календара: СИТ, 2 курс, група 1')).toHaveValue(
      'http://localhost:3000/api/calendars/group-abc',
    );
    expect(screen.getByRole('link', { name: 'Абонирай се' })).toHaveAttribute(
      'href',
      'webcal://localhost:3000/api/calendars/group-abc',
    );
  });

  it('gives steps for Google Calendar, Outlook and Teams and says that refreshing takes time', () => {
    render(<CalendarLinkPanel link={link} />);
    fireEvent.click(screen.getByRole('button', { name: 'Как да добавя разписа в календара си?' }));
    expect(screen.getByRole('heading', { name: 'Google Calendar' })).toBeInTheDocument();
    expect(screen.getByText(/„От URL адрес“/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Outlook' })).toBeInTheDocument();
    expect(screen.getByText(/„Абониране от уеб“/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Microsoft Teams' })).toBeInTheDocument();
    expect(screen.getByText(/Teams показва календара на Outlook/)).toBeInTheDocument();
    expect(screen.getByText(/няколко часа/)).toBeInTheDocument();
  });

  it('copies the address, and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<CalendarLinkPanel link={link} />);
    fireEvent.click(screen.getByRole('button', { name: 'Копирай адреса' }));
    expect(await screen.findByText('Адресът е копиран.')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith('http://localhost:3000/api/calendars/group-abc');
  });

  it('tells how to copy by hand when the browser does not allow it', async () => {
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    render(<CalendarLinkPanel link={link} />);
    fireEvent.click(screen.getByRole('button', { name: 'Копирай адреса' }));
    expect(await screen.findByText(/го копирайте ръчно/)).toBeInTheDocument();
  });
});
