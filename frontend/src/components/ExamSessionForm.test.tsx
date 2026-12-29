import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
});
