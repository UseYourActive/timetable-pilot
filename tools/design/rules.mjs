// Verdicts on the rules of the Impeccable detector (#217). Kept in step with the table of
// docs/quality/Q009-design-detector.md, which gives the evidence of each.
//   block:  a fault the design guide (docs/design.md) or WCAG forbids: a finding fails the job `design` of ci.yml, so the
//           PR cannot merge (#446, #447), unless EXCUSED below names it
//   useful: a real fault of our pages, but not ready to block; a hint only (no rule at the moment)
//   off:    a false alarm, or a rule that does not fit a dense tool full of tables; only counted in the report
// A rule that is not listed shows up as "new" until somebody judges it here and in Q009.

/** @type {Record<string, { verdict: 'block' | 'useful' | 'off', reason: string }>} */
export const VERDICTS = {
  'flat-type-hierarchy': {
    verdict: 'off',
    reason:
      'D3 sets a small, fixed scale for a dense tool (h5 22, h6 18, subtitle1 16, body 14-16 px); the steps of 1.22:1 are chosen, a larger scale would cost rows of the table on every page',
  },
  'nested-cards': {
    verdict: 'block',
    reason:
      'an outlined Paper inside an outlined Paper: two frames for one task, against D4.1 and the "one card per task" layout of the guide; #218 removed the six cases (Exams, Import, Settings)',
  },
  'line-length': {
    verdict: 'block',
    reason:
      'D4.2 keeps a form and its text at most 640 px wide; #218 shortened the one case, a hint of about 120 characters a line on Settings at 1280 px',
  },
  straggler: {
    verdict: 'off',
    reason:
      'one word alone on the last line, on a phone; Bulgarian words are long, at 390 px it cannot be avoided without changing the text, and it is taste, not a fault (epic #219: taste is a remark)',
  },
  'low-contrast': {
    verdict: 'block',
    reason: 'WCAG 1.4.3, like axe in the e2e job; found on the planted page, not on ours',
  },
  'tiny-text': {
    verdict: 'block',
    reason: 'D3.2: nothing smaller than 13 px outside the timetable sheet; found on the planted page, not on ours',
  },
};

/**
 * Single findings that docs/design.md allows on purpose: the scan does not block them and the comment lists them as
 * "excused". `page` is the name of the tab (PAGES in scan.mjs), `selector` the one in design-scan/findings.json, and
 * `reason` names the rule of docs/design.md that allows it (for example "D4.1 exception: ..."). Exactly this rule, page
 * and selector is skipped, never the rule as a whole. Empty since #218 left no exception for the detector.
 * @type {{ rule: string, page: string, selector: string, reason: string }[]}
 */
export const EXCUSED = [];

/**
 * What is wrong with a list of excuses: a missing field, a rule without a verdict, a reason that names no design rule.
 * @param {Partial<(typeof EXCUSED)[number]>[]} excused
 * @returns {string[]}
 */
export function excuseProblems(excused) {
  return excused.flatMap((entry, i) => {
    const problems = ['rule', 'page', 'selector', 'reason']
      .filter((key) => !entry[key]?.trim())
      .map((key) => `excuse ${i + 1} has no ${key}`);
    if (entry.rule && !Object.hasOwn(VERDICTS, entry.rule)) problems.push(`excuse ${i + 1}: ${entry.rule} is no rule of VERDICTS`);
    if (entry.reason?.trim() && !/\bD\d+\.\d+\b/.test(entry.reason)) problems.push(`excuse ${i + 1}: the reason names no rule of docs/design.md`);
    return problems;
  });
}
