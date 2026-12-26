// Sums the PIT reports of the mutation shards (#99) and applies the threshold of
// timetable-app/pom.xml to the whole, the way PIT does for a single run: the share of detected
// mutations among all of them, rounded to a whole percent (MutationStatistics.getPercentageDetected).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Counts of one mutations.xml. */
export function count(xml) {
  const all = xml.match(/<mutation\s[^>]*>/g) ?? [];
  return { total: all.length, detected: all.filter((m) => /detected=['"]true['"]/.test(m)).length };
}

/** The percentage PIT reports: 100 without mutations, else round(100 * detected / total). */
export function percentage({ total, detected }) {
  if (total === 0) return 100;
  return Math.round((100 / total) * detected);
}

/** The value of `pit.mutation.threshold` in a pom. */
export function threshold(pom) {
  const m = pom.match(/<pit\.mutation\.threshold>\s*(\d+)\s*</);
  if (!m) throw new Error('pit.mutation.threshold is not set in the pom');
  return Number(m[1]);
}

/**
 * @param {{name: string, xml: string}[]} reports one per shard
 * @param {string[]} shards the shards that must have a report
 * @param {number} limit the threshold in percent
 */
export function judge(reports, shards, limit) {
  const problems = shards.filter((s) => !reports.some((r) => r.name === s)).map((s) => `no report from the shard ${s}`);
  const sum = reports.map((r) => count(r.xml)).reduce((a, b) => ({ total: a.total + b.total, detected: a.detected + b.detected }), { total: 0, detected: 0 });
  const score = percentage(sum);
  if (score < limit) problems.push(`mutation score ${score}% is below ${limit}%`);
  return { ...sum, score, problems };
}

function find(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? find(join(dir, e.name)) : e.name === 'mutations.xml' ? [join(dir, e.name)] : [],
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // node tools/ci/mutation-score.mjs <dir with one sub-directory per shard> <shard,shard,...>
  const [dir, list] = process.argv.slice(2);
  const reports = readdirSync(dir).flatMap((name) => find(join(dir, name)).map((f) => ({ name: name.replace(/^mutation-report-/, ''), xml: readFileSync(f, 'utf8') })));
  const limit = threshold(readFileSync('timetable-app/pom.xml', 'utf8'));
  const result = judge(reports, list.split(','), limit);
  console.log(`${result.detected} of ${result.total} mutations detected: ${result.score}% (threshold ${limit}%)`);
  for (const p of result.problems) console.error(p);
  if (result.problems.length) process.exit(1);
}
