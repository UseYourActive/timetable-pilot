// Keeps two agents from changing the same files. A ticket names its files in its text (sections "Where to look" and
// "Alerts" and others, as links or in backticks); a pull request shows them.

/** Sections that name files to change. "References" and "Current state" only explain. */
const SECTIONS = /^## (Where to look|Alerts|Findings|Docs to update)\b[^\n]*\n([\s\S]*?)(?=^## |$(?![\s\S]))/gm;
const PATH = /(?:blob|tree)\/main\/([^)#\s]+)|`([\w.-]+\/[\w./-]+?)(?::\d+)?`/g;
/**
 * Files in which many tickets change different places; Git merges those. Measured on 2026-12-26: four PRs open at once
 * shared the API contract and several documents without a conflict there. The list of checks (ci.yml) belongs here too:
 * most tickets only add a step or a job of their own, and on 2026-12-27 one open PR kept twelve tickets waiting for it.
 * A ticket that names only the folder of the workflows adds one; it kept #52 waiting for every PR with a workflow.
 * Database migrations stay exclusive, because their numbers must follow each other.
 *
 * Rule for test files: one joins when at least 5 pairs of PRs open at the same time shared it and at most 30 % of them
 * conflict. Measured on 2026-12-28 with `node tools/orchestrator/conflicts.mjs 175`: tools/ci/ci.test.mjs 2 of 11,
 * tools/github/workflows.test.mjs 2 of 7. Code files stay exclusive: 41 of 80 pairs that shared a file outside this list
 * conflict in it, and two changes that Git merges can still contradict each other.
 */
const SHARED = [/^(README|CHANGELOG|AGENTS)\.md$/, /^docs(\/|$)/, /^agents\/playbooks\//, /\/openapi\.yaml$/, /^\.github\/workflows(\/ci\.yml)?$/, /\/application\.properties$/,
  /^tools\/ci\/ci\.test\.mjs$/, /^tools\/github\/workflows\.test\.mjs$/];
const counts = (path) => !SHARED.some((s) => s.test(path));

/** The files and folders a ticket will probably change. */
export function filesOfTicket({ body, labels }) {
  // They read everything, but write only the thesis, with one list of sources for all chapters
  if (labels.includes('role:thesis-writer')) return ['thesis/sources.md'];
  const paths = [...(body ?? '').replaceAll('\r\n', '\n').matchAll(SECTIONS)]
    .flatMap(([, , text]) => [...text.matchAll(PATH)].map((m) => (m[1] ?? m[2]).replace(/\/$/, '')));
  return [...new Set(paths)].filter(counts);
}

/** The first file or folder of `a` that `b` has too, or null; a folder contains its files. */
export function sharedFile(a, b) {
  const other = b.filter(counts);
  return a.filter(counts).find((x) => other.some((y) => x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`))) ?? null;
}

/** Whether two lists have a file in common; a folder contains its files. */
export const overlap = (a, b) => sharedFile(a, b) !== null;
