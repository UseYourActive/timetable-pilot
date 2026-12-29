import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CoverageNote } from './CoverageNote';

describe('CoverageNote', () => {
  it('names the only department of the data', () => {
    render(<CoverageNote departments={['Софтуерни и интернет технологии']} />);
    expect(screen.getByRole('note')).toHaveTextContent(
      /^Данните съдържат само занятията на преподавателите от катедра „Софтуерни и интернет технологии“\. Занятия на други катедри не са внесени и не се показват\.$/,
    );
  });

  it.each([
    [['А', 'Б'], 'от катедрите „А“ и „Б“. Занятия'],
    [['А', 'Б', 'В'], 'от катедрите „А“, „Б“ и „В“. Занятия'],
    [['А', 'Б', 'В', 'Г', 'Д'], 'от катедрите „А“, „Б“, „В“, „Г“ и „Д“. Занятия'],
  ])('joins the departments %j', (departments, text) => {
    render(<CoverageNote departments={departments} />);
    expect(screen.getByRole('note')).toHaveTextContent(text);
  });

  it.each([
    ['not known yet', undefined],
    ['none', []],
    ['six', ['А', 'Б', 'В', 'Г', 'Д', 'Е']],
  ])('shows nothing for departments: %s', (_, departments) => {
    const { container } = render(<CoverageNote departments={departments} />);
    expect(container).toBeEmptyDOMElement();
  });
});
