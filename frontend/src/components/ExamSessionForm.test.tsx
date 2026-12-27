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
    expect(screen.getByLabelText('Първи ден')).toHaveValue('2027-01-25');
    expect(screen.getByLabelText('Последен ден')).toHaveValue('2027-02-12');
    expect(screen.getByLabelText('Най-малко дни между изпитите (редовно обучение)')).toHaveValue('3');
    expect(screen.getByLabelText('Дни без изпити')).toHaveValue('2027-02-01');
  });

  it('explains a last day before the first day at the field and does not import', async () => {
    const post = vi.spyOn(api, 'POST');
    render(<ExamSessionForm onImported={() => undefined} />);
    await chooseFile(JSON.stringify(doc));
    fireEvent.change(screen.getByLabelText('Последен ден'), { target: { value: '2027-01-20' } });
    expect(screen.getByText('Последният ден е преди първия. Изберете по-късна дата.')).toBeInTheDocument();
    expect(screen.getByLabelText('Последен ден')).toHaveAttribute('aria-invalid', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Импортирай сесията' }));
    expect(post).not.toHaveBeenCalled();
  });

  it('explains a gap that is not a whole number or does not fit into the session', async () => {
    render(<ExamSessionForm onImported={() => undefined} />);
    await chooseFile(JSON.stringify(doc));
    const gap = screen.getByLabelText('Най-малко дни между изпитите (редовно обучение)');
    fireEvent.change(gap, { target: { value: '0' } });
    expect(screen.getByText('Въведете цяло число дни, поне 1.')).toBeInTheDocument();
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
    expect(screen.getByText('Неразпозната дата: утре')).toBeInTheDocument();
  });

  it('says when the file is not a session', async () => {
    render(<ExamSessionForm onImported={() => undefined} />);
    const file = new File(['{ not json'], 'x.json', { type: 'application/json' });
    fireEvent.change(screen.getByLabelText('Файл на сесия'), { target: { files: [file] } });
    expect(await screen.findByText('Файлът не е във формат JSON.')).toBeInTheDocument();
  });

  it('imports the session with the changed dates, gap and non-exam days', async () => {
    const summary = { id: 's1', name: 'Зимна', importedAt: '', kind: 'REGULAR', studyForm: 'FULL_TIME', firstDay: '2027-01-26', lastDay: '2027-02-12', exams: 1 };
    const post = vi.spyOn(api, 'POST').mockReturnValue(answer(summary));
    const onImported = vi.fn();
    render(<ExamSessionForm onImported={onImported} />);
    await chooseFile(JSON.stringify(doc));
    fireEvent.change(screen.getByLabelText('Първи ден'), { target: { value: '2027-01-26' } });
    fireEvent.change(screen.getByLabelText('Най-малко дни между изпитите (редовно обучение)'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Дни без изпити'), { target: { value: '01.02.2027, 2027-02-02' } });
    fireEvent.click(screen.getByRole('button', { name: 'Импортирай сесията' }));
    await waitFor(() => expect(onImported).toHaveBeenCalledWith(summary));
    const body = (post.mock.calls[0][1] as { body: typeof doc }).body;
    expect(body.session).toMatchObject({ firstDay: '2027-01-26', lastDay: '2027-02-12', minDaysBetween: 4 });
    expect(body.nonExamDays).toEqual(['2027-02-01', '2027-02-02']);
    expect(body.exams).toHaveLength(1);
  });
});
