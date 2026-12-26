// The decision of `ci-ok` (#99): every job succeeded, or was skipped because the `changes` job
// said, on purpose, that nothing it tests changed. A failed, cancelled or unexplained skipped job
// fails the gate, and so does a failed `changes` job (its dependants are then skipped).

/**
 * @param {Record<string, {result: string, outputs?: Record<string, string>}>} needs `toJSON(needs)` of ci-ok
 * @returns {string[]} problems; empty when the pull request may merge
 */
export function gate(needs) {
  const problems = [];
  const chosen = needs.changes?.result === 'success' ? (needs.changes.outputs ?? {}) : {};
  if (!needs.changes) problems.push('the changes job is missing');
  for (const [job, { result }] of Object.entries(needs)) {
    if (result === 'success') continue;
    if (result === 'skipped' && chosen[job] === 'false') continue;
    problems.push(`${job}: ${result}${result === 'skipped' ? ' without being left out on purpose' : ''}`);
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const problems = gate(JSON.parse(process.env.NEEDS ?? '{}'));
  for (const p of problems) console.error(p);
  if (problems.length) process.exit(1);
  console.log('All jobs succeeded or were left out on purpose.');
}
