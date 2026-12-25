import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fullTime, isoDate, partTime, resits } from './exams.mjs';

test('exams are read below the header of their group', () => {
  const rows = [['ИЗПИТНА СЕСИЯ'], ['Курс:', 'Поток:', 'Група:', 'Специалност:'], ['1', '6', '2', 'СИТ'], ['Дисциплина:', 'Преподавател:', 'Дата:', 'Зала:', 'Час:'], ['Физика', 'доц. А', '28.01.2027', '212 Е', '13'], ['', '', '', '', '']];
  assert.deepEqual(fullTime(rows), [{ course: 1, stream: '6', group: '2', specialty: 'СИТ', discipline: 'Физика', teacher: 'доц. А', date: '2027-01-28', hour: 13, room: '212 Е' }]);
});

test('part-time rows have a regular and a resit date, and a split hour is repaired', () => {
  const rows = [['Курс:', 'Специалност:'], ['1', 'МТТ'], ['Математика', 'доц. Б', '24.10.2026', '114 М', '11', '28.11.2026', '114 М', '1 3']];
  assert.deepEqual(partTime(rows)[0].resit, { date: '2026-11-28', hour: 13, room: '114 М' });
});

test('resits start at 9 unless the room says otherwise', () => {
  const rows = [['Катедра СИТ'], ['1.', 'доц. А', '02.02.2027 г.', '701 М - от 10 ч.'], ['', 'Катедра', 'МТМ'], ['1.', 'доц. Б', '03.02.2027 г.', '216 М']];
  assert.deepEqual(resits(rows).map((x) => [x.department, x.hour, x.room]), [['СИТ', 10, '701 М'], ['МТМ', 9, '216 М']]);
  assert.equal(isoDate('няма'), null);
});

test('the saved schedules are complete', () => {
  const saved = JSON.parse(readFileSync('data/umo/exams/exams.json', 'utf8'));
  assert.deepEqual([saved.regular.length, saved.partTime.length, saved.resit.length], [537, 536, 222]);
  assert.ok(saved.regular.every((x) => x.date && x.hour && x.room && x.teacher && x.specialty));
});
