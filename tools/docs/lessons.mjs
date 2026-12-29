// Checks the form of docs/lessons.md: every entry has a rule, is short, and is there once.
// Pure functions here; lessons.test.mjs runs them on the file.
export const FILE = 'docs/lessons.md';
export const MAX_LINES = 5;

/** The entries (level-three headings) with their group, line number and the lines of text below, without empty ones. */
export function entries(text) {
  const found = [];
  let group = null;
  let entry = null;
  text.split(/\r?\n/).forEach((line, i) => {
    if (line.startsWith('## ')) {
      group = line.slice(3).trim();
      entry = null;
    } else if (line.startsWith('### ')) {
      entry = { group, heading: line.slice(4).trim(), line: i + 1, body: [] };
      found.push(entry);
    } else if (entry && line.trim()) {
      entry.body.push(line);
    }
  });
  return found;
}

/** What a reader sees as the heading: without the date and links in brackets at its end, code marks and case. */
export function title(heading) {
  return heading.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s*\([^()]*\)$/, '').replaceAll('`', '').trim().toLowerCase();
}

/** Problems of the lessons; empty when the form is right. */
export function problems(text) {
  const found = [];
  const seen = new Map();
  for (const { heading, line, body } of entries(text)) {
    const where = `${FILE}:${line}: "${heading}"`;
    if (!body.some((l) => l.startsWith('**Rule:**'))) found.push(`${where} has no line that starts with **Rule:**`);
    if (body.length > MAX_LINES) found.push(`${where} has ${body.length} lines of text, at most ${MAX_LINES} allowed`);
    const key = title(heading);
    if (seen.has(key)) found.push(`${where} has the same heading as line ${seen.get(key)}; join the two`);
    else seen.set(key, line);
  }
  return found;
}
