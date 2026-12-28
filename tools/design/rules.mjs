// Verdicts on the rules of the Impeccable detector that found something on our pages (#217). Kept in step with
// the table of docs/quality/Q008-design-detector.md.
//   useful:   a real fault of our pages; a candidate to block later
//   off:      a false alarm or a rule that does not fit a tool full of tables; left out of the report
// A rule that is not listed is shown as "new" until somebody judges it.

/** @type {Record<string, { verdict: 'useful' | 'off', reason: string }>} */
export const VERDICTS = {};
