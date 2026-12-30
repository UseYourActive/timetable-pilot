import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ViolationsList } from './ViolationsList';

describe('ViolationsList', () => {
  it('explains hard violations first', () => {
    render(
      <ViolationsList
        violations={[
          { constraint: 'Конфликт на зала', rule: 'R10', hard: true, matches: 2, score: '-2hard', examples: ['л. X ↔ л. Y'] },
          { constraint: 'Дупки', rule: 'R13', hard: false, matches: 5, score: '-5soft', examples: [] },
        ]}
      />,
    );
    expect(screen.getByText(/Нарушени твърди правила: R10 Конфликт на зала \(2\)/)).toBeInTheDocument();
    expect(screen.getByText('л. X ↔ л. Y')).toBeInTheDocument();
  });

  it('shows why the data makes a conflict unavoidable', () => {
    render(
      <ViolationsList
        violations={[
          {
            constraint: 'Конфликт на преподавател',
            rule: 'R10',
            hard: true,
            matches: 1,
            score: '-1hard',
            examples: [],
            causes: ['Г. Копчев: 35 задочни занятия, а свободните 3-часови блока в периода са 34'],
          },
        ]}
      />,
    );
    expect(screen.getByText(/35 задочни занятия/)).toBeInTheDocument();
  });

  it('shows the dates of an example as ДД.ММ.ГГГГ, not as the server writes them (design D7.4)', () => {
    render(
      <ViolationsList
        violations={[
          { constraint: 'Изпити в един ден', rule: 'E7', hard: false, matches: 1, score: '-1soft', examples: ['Г ↔ 2027-02-05 ↔ 2'] },
        ]}
      />,
    );
    expect(screen.getByText('Г ↔ 05.02.2027 г. ↔ 2')).toBeInTheDocument();
  });

  it('confirms when hard rules hold', () => {
    render(
      <ViolationsList violations={[{ constraint: 'Дупки', rule: 'R13', hard: false, matches: 1, score: '-1soft', examples: [] }]} />,
    );
    expect(screen.getByText(/Всички задължителни правила/)).toBeInTheDocument();
  });

  it('shows a preferred time that is met as a wish kept, not as a broken rule (E12)', () => {
    render(
      <ViolationsList
        violations={[
          { constraint: 'Изпит в предпочитан от преподавателя час', rule: 'E12', hard: false, matches: 2, score: '10soft', reward: true, examples: [] },
        ]}
      />,
    );
    expect(screen.getByText('Няма нарушени правила.')).toBeInTheDocument();
    expect(screen.getByText('спазено желание')).toBeInTheDocument();
    expect(screen.queryByText('меко')).not.toBeInTheDocument();
  });

  it('confirms a perfect score', () => {
    render(<ViolationsList violations={[]} />);
    expect(screen.getByText('Няма нарушени правила.')).toBeInTheDocument();
  });
});
