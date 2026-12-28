import { Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from '@mui/material';
import type { CourseProject } from '../api/client';
import { useShowMore } from './ShowMore';

/** How the language codes of the export are shown; an unknown code is shown as it is. */
const LANGUAGES: Record<string, string> = { BULGARIAN: 'български', ENGLISH: 'английски' };

/** The course projects of a dataset: text columns, so everything aligns left (design D5.2). */
export function CourseProjectsTable({ projects }: { projects: CourseProject[] }) {
  const { visible, more } = useShowMore(projects.length);
  return (
    <>
      <TableContainer>
        <Table aria-label="Курсови проекти">
          <TableHead>
            <TableRow>
              {['Дисциплина', 'Преподавател', 'Специалност', 'Курс', 'Група', 'Език', 'Зала'].map((h) => (
                <TableCell key={h}>{h}</TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {projects.slice(0, visible).map((p, i) => (
              <TableRow key={i}>
                <TableCell>{p.discipline}</TableCell>
                <TableCell>{p.teacherName}</TableCell>
                <TableCell>{p.specialty}</TableCell>
                <TableCell>{p.course}</TableCell>
                <TableCell>{p.group}</TableCell>
                <TableCell>{LANGUAGES[p.language ?? ''] ?? p.language}</TableCell>
                <TableCell>{p.room}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {more}
    </>
  );
}
