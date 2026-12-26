import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './api/client';
import { App } from './App';

describe('App', () => {
  afterEach(() => vi.restoreAllMocks());

  it('lets the tab bar scroll so every tab is reachable on a narrow screen', () => {
    vi.spyOn(api, 'GET').mockReturnValue(
      Promise.resolve({ data: [], error: undefined, response: new Response() }) as never,
    );
    render(<App />);

    const bar = screen.getByRole('tablist', { name: 'Раздели' });
    expect(bar.closest('.MuiTabs-scroller')).toHaveClass('MuiTabs-scrollableX');
    expect(screen.getByRole('tab', { name: 'Преподаватели' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Настройки' })).toBeInTheDocument();
  });
});
