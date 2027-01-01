/** A test file with its size in bytes. */
export interface SizedFile {
  path: string;
  size: number;
}

/** What starting a file costs beside its tests, as bytes of test code, so small files do not all gather in one part. */
const START = 6000;

/**
 * Divides test files into `count` parts of about the same work, measured by their size: the largest file first, each
 * into the part with the least so far (#1012). The same files always give the same parts, in whatever order they come,
 * because every part is worked out on a machine of its own.
 */
export function partsBySize<T extends SizedFile>(files: readonly T[], count: number): T[][] {
  const parts = Array.from({ length: count }, () => ({ files: [] as T[], work: 0 }));
  const byPath = (a: T, b: T) => (a.path < b.path ? -1 : Number(a.path > b.path));
  for (const file of [...files].sort((a, b) => b.size - a.size || byPath(a, b))) {
    const least = parts.reduce((best, part) => (part.work < best.work ? part : best));
    least.files.push(file);
    least.work += file.size + START;
  }
  return parts.map((part) => part.files);
}
