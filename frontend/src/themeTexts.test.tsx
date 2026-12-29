import { Autocomplete, TextField, ThemeProvider } from '@mui/material';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { theme } from './theme';

function show(props: { value?: string; loading?: boolean; noOptionsText?: string } = {}) {
  const { value = null, loading, noOptionsText } = props;
  render(
    <ThemeProvider theme={theme}>
      <Autocomplete
        options={loading ? [] : ['СИТ 2 к. гр. 1']}
        value={value}
        loading={loading}
        {...(noOptionsText && { noOptionsText })}
        renderInput={(params) => <TextField {...params} label="Група" />}
      />
    </ThemeProvider>,
  );
}

function type(text: string) {
  const input = screen.getByLabelText('Група');
  // Without the focus of a real user, Material UI takes the typed text back.
  act(() => input.focus());
  fireEvent.change(input, { target: { value: text } });
}

describe('Autocomplete under the theme', () => {
  it('says in Bulgarian that nothing matches', () => {
    show();
    type('zzz');
    expect(screen.getByText('Няма съвпадения')).toBeInTheDocument();
  });

  it('says in Bulgarian that the options are loading', () => {
    show({ loading: true });
    type('zzz');
    expect(screen.getByText('Зареждане…')).toBeInTheDocument();
  });

  it('names its buttons in Bulgarian', () => {
    show({ value: 'СИТ 2 к. гр. 1' });
    // Material UI hides "Изчисти" until hover or focus, and a hidden button has no computed name.
    expect(screen.getByTitle('Изчисти')).toHaveAttribute('aria-label', 'Изчисти');
    fireEvent.click(screen.getByRole('button', { name: 'Отвори' }));
    expect(screen.getByRole('button', { name: 'Затвори' })).toBeInTheDocument();
    expect(screen.queryByTitle(/[a-z]/i)).not.toBeInTheDocument();
  });

  it('keeps the special text of a field', () => {
    show({ noOptionsText: 'Няма такъв преподавател' });
    type('zzz');
    expect(screen.getByText('Няма такъв преподавател')).toBeInTheDocument();
    expect(screen.queryByText('Няма съвпадения')).not.toBeInTheDocument();
  });
});
