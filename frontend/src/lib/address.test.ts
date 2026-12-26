import { describe, expect, it } from 'vitest';
import { addressFromQuery, hasFilter, queryFromAddress } from './address';

describe('filters in the address', () => {
  it('reads back every filter it wrote', () => {
    const query = {
      specialty: 'Софтуерни и интернет технологии',
      course: 2,
      group: '1',
      teacher: 'e433c891-126b-4b8f-9e6e-54e4a827cae2',
      studyForm: 'FULL_TIME',
      academicYear: '2026/2027',
      department: 'Софтуерни и интернет технологии',
      faculty: 'Факултет по изчислителна техника и автоматизация',
    };
    expect(queryFromAddress(addressFromQuery(query))).toEqual(query);
  });

  it('writes back the same address it read', () => {
    const address = '?specialty=%D0%A1%D0%98%D0%A2&course=3&group=2';
    expect(addressFromQuery(queryFromAddress(address))).toBe(address);
  });

  it('never keeps a faculty number or a free text in the address', () => {
    expect(addressFromQuery({ q: '21621234', specialty: 'СИТ' })).toBe('?specialty=%D0%A1%D0%98%D0%A2');
    expect(queryFromAddress('?facultyNumber=21621234&q=x')).toEqual({});
  });

  it('leaves out empty, unknown and malformed values', () => {
    expect(queryFromAddress('?course=abc&group=&color=red')).toEqual({});
    expect(addressFromQuery({})).toBe('');
  });

  it('leaves out a course the timetable cannot have', () => {
    expect(queryFromAddress('?course=7')).toEqual({});
    expect(queryFromAddress('?course=0')).toEqual({});
    expect(queryFromAddress('?course=6')).toEqual({ course: 6 });
  });

  it('tells whether a filter is chosen', () => {
    expect(hasFilter({})).toBe(false);
    expect(hasFilter({ q: 'x' })).toBe(false);
    expect(hasFilter({ course: 1 })).toBe(true);
  });
});
