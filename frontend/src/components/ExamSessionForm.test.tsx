import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client';
import { ExamSessionForm } from './ExamSessionForm';

const doc = {
  session: {
    kind: 'REGULAR',
    studyForm: 'FULL_TIME',
    firstDay: '2027-01-25',
    lastDay: '2027-02-12',
    minDaysBetween: 3,
  },
  nonExamDays: ['2027-02-01'],
  exams: [{ id: 'a', discipline: 'Математика 2', examiners: ['А'], students: 30 }],
};

function answer(data: unknown, status = 201) {
  return Promise.resolve({ data, error: undefined, response: new Response(null, { status }) }) as never;
}

async function chooseFile(content: string) {
  const file = new File([content], 'session.json', { type: 'application/json' });
  fireEvent.change(screen.getByLabelText('Файл на сесия'), { target: { files: [file] } });
  await screen.findByLabelText('Първи ден');
}

describe('ExamSessionForm', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows the settings of the chosen file', async () => {
    render(<ExamSessionForm onImported={() => undefined} />);
    await chooseFile(JSON.stringify(doc));
    expect(screen.getByText('редовна сесия, редовно обучение, 1 изпита')).toBeInTheDocument();
    expect(screen.getByLabelText('Първи ден')).toHaveValue('25.01.2027');
    expect(screen.getByLabelText('Последен ден')).toHaveValue('12.02.2027');
    expect(screen.getByLabelText('Най-малко дни между изпитите (редовно обучение)')).toHaveValue('3');
    expect(screen.getByLabelText('Дни без изпити')).toHaveValue('01.02.2027');
  });

  it('explains a last day before the first day at the field and does not import', async () => {
    const post = vi.spyOn(api, 'POST');
    render(<ExamSessionForm onImported={() => undefined} />);
    await chooseFile(JSON.stringify(doc));
    fireEvent.change(screen.getByLabelText('Последен ден'), { target: { value: '20.01.2027' } });
    expect(screen.getByText('Последният ден е преди първия. Изберете по-късна дата.')).toBeInTheDocument();
    expect(screen.getByLabelText('Последен ден')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Импортирай сесията' })).toBeDisabled();
    fireEvent.submit(screen.getByLabelText('Последен ден').closest('form')!);
    expect(post).not.toHaveBeenCalled();
  });

  it('explains a day that is not a date at the field', async () => {
    render(<ExamSessionForm onImported={() => undefined} />);
    await chooseFile(JSON.stringify(doc));
    fireEvent.change(screen.getByLabelText('Първи ден'), { target: { value: '32.13.2027' } });
    expect(screen.getByText('Неразпозната дата. Въведете я като ДД.ММ.ГГГГ, например 25.01.2027.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Импортирай сесията' })).toBeDisabled();
  });

  it('explains a gap that is not a whole number or does not fit into the session', async () => {
    render(<ExamSessionForm onImported={() => undefined} />);
    await chooseFile(JSON.stringify(doc));
    const gap = screen.getByLabelText('Най-малко дни между изпитите (редовно обучение)');
    fireEvent.change(gap, { target: { value: '0' } });
    expect(screen.getByText('Въведете цяло число дни, поне 1.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Импортирай сесията' })).toBeDisabled();
    fireEvent.change(gap, { target: { value: '2,5' } });
    expect(screen.getByText('Въведете цяло число дни, поне 1.')).toBeInTheDocument();
    fireEvent.change(gap, { target: { value: '30' } });
    expect(screen.getByText('Сесията е 19 дни; между два изпита не може да има повече от 18 дни.')).toBeInTheDocument();
    expect(gap).toHaveAttribute('aria-invalid', 'true');
  });

  it('explains a non-exam day that is not a date', async () => {
    render(<ExamSessionForm onImported={() => undefined} />);
    await chooseFile(JSON.stringify(doc));
    fireEvent.change(screen.getByLabelText('Дни без изпити'), { target: { value: '01.02.2027, утре' } });
    expect(screen.getByText('Неразпозната дата: утре. Въведете я като ДД.ММ.ГГГГ, например 01.02.2027.')).toBeInTheDocument();
  });

  it('says when the file is not a session', async () => {
    render(<ExamSessionForm onImported={() => undefined} />);
    expect(screen.getByText('Избери файл на сесия')).toBeInTheDocument();
    const file = new File(['{ not json'], 'x.json', { type: 'application/json' });
    fireEvent.change(screen.getByLabelText('Файл на сесия'), { target: { files: [file] } });
    expect(await screen.findByText('Файлът не е във формат JSON. Изберете файла на сесията (.json) и опитайте отново.')).toBeInTheDocument();
  });

  it.each([
    ['firstDay', { ...doc, session: { ...doc.session, firstDay: 20270125 } }],
    ['nonExamDays', { ...doc, nonExamDays: '2027-02-01' }],
    ['kind', { ...doc, session: { ...doc.session, kind: 'WINTER' } }],
  ])('names the wrong field %s without a form, and a corrected file replaces the error', async (field, wrong) => {
    render(<ExamSessionForm onImported={() => undefined} />);
    const file = new File([JSON.stringify(wrong)], 'session.json', { type: 'application/json' });
    fireEvent.change(screen.getByLabelText('Файл на сесия'), { target: { files: [file] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(`Полето „${field}“`);
    expect(screen.queryByLabelText('Първи ден')).not.toBeInTheDocument();

    await chooseFile(JSON.stringify(doc));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Първи ден')).toHaveValue('25.01.2027');
  });

  it('empties the input after each choice, so the same file can be chosen again', async () => {
    render(<ExamSessionForm onImported={() => undefined} />);
    const emptied = vi.spyOn(screen.getByLabelText<HTMLInputElement>('Файл на сесия'), 'value', 'set');
    await chooseFile(JSON.stringify(doc));
    expect(emptied.mock.calls).toEqual([['']]);
    await chooseFile(JSON.stringify(doc));
    expect(emptied.mock.calls).toEqual([[''], ['']]);
  });

  it('says when the file cannot be read and removes the form of the file before', async () => {
    render(<ExamSessionForm onImported={() => undefined} />);
    await chooseFile(JSON.stringify(doc));
    const file = new File(['{}'], 'session.json', { type: 'application/json' });
    vi.spyOn(file, 'text').mockRejectedValue(new DOMException('gone', 'NotReadableError'));
    fireEvent.change(screen.getByLabelText('Файл на сесия'), { target: { files: [file] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Файлът не може да бъде прочетен. Проверете дали още е на същото място и го изберете отново.',
    );
    expect(screen.queryByLabelText('Първи ден')).not.toBeInTheDocument();
  });

  it('imports the session with the changed dates, gap and non-exam days', async () => {
    const summary = { id: 's1', name: 'Зимна', importedAt: '', kind: 'REGULAR', studyForm: 'FULL_TIME', firstDay: '2027-01-26', lastDay: '2027-02-12', exams: 1 };
    const post = vi.spyOn(api, 'POST').mockReturnValue(answer(summary));
    const onImported = vi.fn();
    render(<ExamSessionForm onImported={onImported} />);
    await chooseFile(JSON.stringify(doc));
    fireEvent.change(screen.getByLabelText('Първи ден'), { target: { value: '26.01.2027' } });
    fireEvent.change(screen.getByLabelText('Най-малко дни между изпитите (редовно обучение)'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Дни без изпити'), { target: { value: '01.02.2027, 2027-02-02' } });
    fireEvent.click(screen.getByRole('button', { name: 'Импортирай сесията' }));
    await waitFor(() => expect(onImported).toHaveBeenCalledWith(summary));
    const body = (post.mock.calls[0][1] as { body: typeof doc }).body;
    expect(body.session).toMatchObject({ firstDay: '2027-01-26', lastDay: '2027-02-12', minDaysBetween: 4 });
    expect(body.nonExamDays).toEqual(['2027-02-01', '2027-02-02']);
    expect(body.exams).toHaveLength(1);
  });

  it('leaves the gap to the server when the file has none', async () => {
    const summary = { id: 's2', name: 'Поправителна', importedAt: '', kind: 'RESIT', studyForm: 'FULL_TIME', firstDay: '2027-01-25', lastDay: '2027-02-12', exams: 1 };
    const post = vi.spyOn(api, 'POST').mockReturnValue(answer(summary));
    const onImported = vi.fn();
    const settings: Partial<typeof doc.session> = { ...doc.session, kind: 'RESIT' };
    delete settings.minDaysBetween;
    render(<ExamSessionForm onImported={onImported} />);
    await chooseFile(JSON.stringify({ ...doc, session: settings }));
    expect(screen.getByLabelText('Най-малко дни между изпитите (редовно обучение)')).toHaveValue('');
    expect(
      screen.getByText('Празно поле: важи настройката на сървъра, по подразбиране 1 ден за поправителна сесия.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Импортирай сесията' }));
    await waitFor(() => expect(onImported).toHaveBeenCalledWith(summary));
    const body = (post.mock.calls[0][1] as { body: typeof doc }).body;
    expect(body.session).not.toHaveProperty('minDaysBetween');
    expect(body.session).toMatchObject({ kind: 'RESIT', firstDay: '2027-01-25', lastDay: '2027-02-12' });
  });

  it('sends the form from the last field (Enter submits the form)', async () => {
    const summary = { id: 's3', name: 'Зимна', importedAt: '', kind: 'REGULAR', studyForm: 'FULL_TIME', firstDay: '2027-01-25', lastDay: '2027-02-12', exams: 1 };
    vi.spyOn(api, 'POST').mockReturnValue(answer(summary));
    const onImported = vi.fn();
    render(<ExamSessionForm onImported={onImported} />);
    await chooseFile(JSON.stringify(doc));
    const name = screen.getByLabelText('Име (по желание)');
    fireEvent.change(name, { target: { value: 'Зимна' } });
    const form = name.closest('form')!;
    expect(form).toContainElement(screen.getByRole('button', { name: 'Импортирай сесията' }));
    expect(screen.getByRole('button', { name: 'Импортирай сесията' })).toHaveAttribute('type', 'submit');
    fireEvent.submit(form);
    await waitFor(() => expect(onImported).toHaveBeenCalledWith(summary));
  });

  describe('from the imported data', () => {
    const proposal = {
      semester: 'ZIMEN',
      academicYear: 2026,
      exams: ['Бази от данни', 'Физика'].map((discipline, i) => ({
        id: `exam-${i + 1}`,
        discipline,
        examiners: ['Иван Иванов'],
        students: 30,
        groups: [{ specialty: 'СИТ', course: 2, group: '1', language: 'BULGARIAN' }],
      })),
    };
    const name = (discipline: string) => `${discipline}, СИТ, 2 курс, група 1 (български)`;
    const tick = (discipline: string) => screen.getByRole('checkbox', { name: `Избери ${name(discipline)}` });
    const create = () => screen.getByRole('button', { name: /Създай сесията/ });
    const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

    function mockGet() {
      return vi.spyOn(api, 'GET').mockImplementation(((path: string) =>
        answer(
          path === '/api/datasets' ? [{ id: 'd1', name: 'ai-sit.json', importedAt: '2026-12-29T10:00:00Z' }] : proposal,
          200,
        )) as never);
    }

    async function openList() {
      fireEvent.click(screen.getByRole('button', { name: 'Състави от импортирани данни' }));
      await screen.findByText('Избрани: 0 от 2');
    }

    function typeDates() {
      type('Първи ден', '11.01.2027');
      type('Последен ден', '30.01.2027');
    }

    it('shows the fields, with empty dates, only with a ticked exam', async () => {
      mockGet();
      render(<ExamSessionForm onImported={() => undefined} />);
      await openList();
      expect(screen.queryByLabelText('Първи ден')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Създай сесията/ })).not.toBeInTheDocument();
      fireEvent.click(tick('Физика'));
      expect(screen.getByLabelText('Първи ден')).toHaveValue('');
      expect(screen.getByLabelText('Последен ден')).toHaveValue('');
      expect(screen.getByLabelText('Първи ден')).toHaveAccessibleDescription(
        'Въведете първия ден на сесията, например 25.01.2027.',
      );
      expect(create()).toBeDisabled();
      typeDates();
      expect(create()).toBeEnabled();
      fireEvent.click(tick('Физика'));
      expect(screen.queryByRole('button', { name: /Създай сесията/ })).not.toBeInTheDocument();
    });

    it('sends exactly the ticked exams with their edits, once, and closes the list', async () => {
      mockGet();
      let finish: (value: unknown) => void = () => undefined;
      const post = vi.spyOn(api, 'POST').mockReturnValue(new Promise((resolve) => (finish = resolve)));
      const onImported = vi.fn();
      render(<ExamSessionForm onImported={onImported} />);
      await openList();
      fireEvent.click(tick('Физика'));
      type(`Изпитващи: ${name('Физика')}`, 'Анна Ананиева, Петър Петров');
      type(`Студенти: ${name('Физика')}`, '45');
      typeDates();
      type('Дни без изпити', '18.01.2027');
      fireEvent.click(create());

      expect(create()).toBeDisabled();
      expect(screen.getByRole('progressbar', { name: 'Създаване' })).toBeInTheDocument();
      fireEvent.click(create());
      fireEvent.submit(create().closest('form')!);
      expect(post).toHaveBeenCalledTimes(1);
      expect(post).toHaveBeenCalledWith('/api/exam-sessions', {
        params: { query: {} },
        body: {
          session: {
            kind: 'REGULAR', studyForm: 'FULL_TIME', semester: 'ZIMEN', academicYear: 2026,
            firstDay: '2027-01-11', lastDay: '2027-01-30',
          },
          nonExamDays: ['2027-01-18'],
          exams: [{ ...proposal.exams[1], examiners: ['Анна Ананиева', 'Петър Петров'], students: 45 }],
        },
      });

      const summary = { id: 's9' };
      await act(() => {
        finish({ data: summary, error: undefined, response: new Response(null, { status: 201 }) });
        return Promise.resolve();
      });
      expect(onImported).toHaveBeenCalledWith(summary);
      expect(screen.queryByLabelText('Импорт')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Първи ден')).not.toBeInTheDocument();
    });

    it('keeps the button disabled while a ticked exam is wrong, but not for one that is not ticked', async () => {
      mockGet();
      render(<ExamSessionForm onImported={() => undefined} />);
      await openList();
      fireEvent.click(tick('Физика'));
      typeDates();
      type(`Студенти: ${name('Бази от данни')}`, '0');
      expect(create()).toBeEnabled();
      type(`Студенти: ${name('Физика')}`, '0');
      expect(create()).toBeDisabled();
    });

    it("shows the server's reason and keeps ticks and edits after a refused request", async () => {
      mockGet();
      vi.spyOn(api, 'POST').mockResolvedValue({
        data: undefined,
        error: {
          detail:
            'Твърде дълъг период „Изпитна сесия“: 2027-01-11 – 2029-01-30 са 751 дни, а са позволени най-много 366 дни.',
        },
        response: new Response(null, { status: 400 }),
      });
      const onImported = vi.fn();
      render(<ExamSessionForm onImported={onImported} />);
      await openList();
      fireEvent.click(tick('Физика'));
      type(`Студенти: ${name('Физика')}`, '45');
      typeDates();
      type('Последен ден', '30.01.2029');
      fireEvent.click(create());
      expect(
        await screen.findByText(
          'Сесията не беше създадена. Твърде дълъг период „Изпитна сесия“: 11.01.2027 г. – 30.01.2029 г. са 751 дни, а са позволени най-много 366 дни.',
        ),
      ).toBeInTheDocument();
      expect(onImported).not.toHaveBeenCalled();
      expect(tick('Физика')).toBeChecked();
      expect(screen.getByLabelText(`Студенти: ${name('Физика')}`)).toHaveValue('45');
      expect(create()).toBeEnabled();
    });

    it.each([
      'The session has no exam day',
      'Грешно поле exams[0].students: Numeric value (99999999999) out of range of int (-2147483648 - 2147483647)',
    ])('never shows the English reason "%s"', async (detail) => {
      mockGet();
      vi.spyOn(api, 'POST').mockResolvedValue({
        data: undefined,
        error: { detail },
        response: new Response(null, { status: 400 }),
      });
      render(<ExamSessionForm onImported={() => undefined} />);
      await openList();
      fireEvent.click(tick('Физика'));
      typeDates();
      fireEvent.click(create());
      expect(
        await screen.findByText(
          'Сесията не беше създадена. Сървърът не прие данните на сесията. Проверете датите, изпитващите и броя на студентите и опитайте отново.',
        ),
      ).toBeInTheDocument();
    });

    it('explains a session without an exam day at the field that has to change', async () => {
      mockGet();
      render(<ExamSessionForm onImported={() => undefined} />);
      await openList();
      fireEvent.click(tick('Физика'));
      type('Първи ден', '17.01.2027');
      type('Последен ден', '17.01.2027');
      expect(screen.getByLabelText('Последен ден')).toHaveAccessibleDescription(/няма ден за изпити/);
      expect(create()).toBeDisabled();
      type('Последен ден', '18.01.2027');
      expect(create()).toBeEnabled();
      type('Дни без изпити', '18.01.2027');
      expect(screen.getByLabelText('Дни без изпити')).toHaveAccessibleDescription(/Не остава нито един ден/);
      expect(create()).toBeDisabled();
    });

    it('has one source at a time: the list drops the file, and a file closes the list', async () => {
      mockGet();
      render(<ExamSessionForm onImported={() => undefined} />);
      await chooseFile(JSON.stringify(doc));
      await openList();
      expect(screen.queryByLabelText('Първи ден')).not.toBeInTheDocument();
      fireEvent.click(tick('Физика'));
      expect(screen.getByLabelText('Първи ден')).toHaveValue('');

      await chooseFile(JSON.stringify(doc));
      expect(screen.queryByLabelText('Импорт')).not.toBeInTheDocument();
      await waitFor(() => expect(screen.getByLabelText('Първи ден')).toHaveValue('25.01.2027'));
      expect(screen.getByRole('button', { name: 'Импортирай сесията' })).toBeEnabled();
      await openList();
      expect(tick('Физика')).not.toBeChecked();
    });

    it('ignores a file that is read only after the list was opened', async () => {
      mockGet();
      render(<ExamSessionForm onImported={() => undefined} />);
      const file = new File(['{}'], 'session.json', { type: 'application/json' });
      let finish: (text: string) => void = () => undefined;
      vi.spyOn(file, 'text').mockReturnValue(new Promise((resolve) => (finish = resolve)));
      fireEvent.change(screen.getByLabelText('Файл на сесия'), { target: { files: [file] } });
      await openList();
      await act(() => {
        finish('{ not json');
        return Promise.resolve();
      });
      expect(screen.queryByText(/Файлът не е във формат JSON/)).not.toBeInTheDocument();
      expect(screen.getByText('Избрани: 0 от 2')).toBeInTheDocument();
    });
  });
});
