import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FilterSelect } from './FilterSelect';

const HINT = /^Показани са/;

function show(props: Partial<Parameters<typeof FilterSelect>[0]>) {
  const onChange = vi.fn();
  render(<FilterSelect label="Курс" value={undefined} values={[2]} onChange={onChange} {...props} />);
  return { select: screen.getByRole('combobox', { name: 'Курс' }), onChange };
}

describe('FilterSelect (#499)', () => {
  it('says how many values the other filters leave, in a text linked to the select', () => {
    const { select } = show({ total: 4 });
    expect(select).toHaveAccessibleDescription('Показани са 1 от 4 — ограничени от другите филтри');
  });

  it.each([
    ['every value is offered', { values: [1, 2, 3, 4], total: 4 }],
    ['the select has a value of its own', { value: 2, total: 4 }],
    ['the number of all values is not known', {}],
    ['the offered values still load', { values: undefined, total: 4 }],
  ])('says nothing when %s', (_, props) => {
    const { select } = show(props);
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
    expect(select).not.toHaveAttribute('aria-describedby');
  });

  it('still offers its values and "Всички" without the number of all values', async () => {
    const { select, onChange } = show({});
    fireEvent.mouseDown(select);
    const list = await screen.findByRole('listbox');
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['Всички', '2']);
    fireEvent.click(within(list).getByRole('option', { name: '2' }));
    expect(onChange).toHaveBeenCalledWith(2);
  });
});
