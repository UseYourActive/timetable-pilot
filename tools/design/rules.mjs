// Verdicts on the rules of the Impeccable detector (#217). Kept in step with the table of
// docs/quality/Q009-design-detector.md, which gives the evidence of each.
//   block:  a measured fault with no taste in it: a finding fails the job `design` of ci.yml, so the PR cannot merge (#446)
//   useful: a real fault of our pages, or one the design guide (docs/design.md) forbids; a hint only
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
    verdict: 'useful',
    reason:
      'an outlined Paper inside an outlined Paper (Exams, Import, Settings): two frames for one task, against D4.1 and the "one card per task" layout of the guide; #218 decides each case',
  },
  'line-length': {
    verdict: 'useful',
    reason: 'a hint of about 120 characters a line on Settings at 1280 px; D4.2 keeps a form and its text at most 640 px wide',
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
