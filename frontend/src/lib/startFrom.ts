import type { ClassMatches, DatasetSummary, TimetableStatus } from '../api/client';
import { counted } from './format';

const time = (iso: string) => new Date(iso).getTime();

/**
 * The timetables a run of the chosen data can continue from (F2): for each dataset imported before it, the
 * published timetable, else the newest solved draft. The newest import comes first.
 */
export function startOptions(
  datasets: Pick<DatasetSummary, 'id' | 'importedAt'>[],
  runs: TimetableStatus[],
  chosenDataset: string,
): TimetableStatus[] {
  const chosen = datasets.find((d) => d.id === chosenDataset);
  if (!chosen) return [];
  const newestFirst = runs
    .filter((r) => r.status === 'SOLVED')
    .sort((a, b) => time(b.createdAt) - time(a.createdAt));
  return datasets
    .filter((d) => time(d.importedAt) < time(chosen.importedAt))
    .sort((a, b) => time(b.importedAt) - time(a.importedAt))
    .flatMap((d) => {
      const solved = newestFirst.filter((r) => r.datasetId === d.id);
      const offered =
        solved.find((r) => r.publication === 'PUBLISHED') ?? solved.find((r) => r.publication === 'DRAFT');
      return offered ? [offered] : [];
    });
}

/** "249 занятия са разпознати, 1 е ново, 2 отпадат.": what a start from the older timetable would find. */
export function matchSentence({
  recognised,
  added,
  removed,
}: Pick<ClassMatches, 'recognised' | 'added' | 'removed'>): string {
  return (
    `${counted(recognised, 'занятие е разпознато', 'занятия са разпознати')}, ` +
    `${counted(added, 'е ново', 'са нови')}, ${counted(removed, 'отпада', 'отпадат')}.`
  );
}
