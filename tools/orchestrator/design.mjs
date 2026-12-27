// The verdict of the designer (agents/roles/designer.md): only a broken rule of docs/design.md rejects a page, and a
// later review of the same PR adds no demands for parts that did not change. Pure, so every rule is unit-tested.

/** Marks the comment with the mockup on a ticket, so the frontend developer and a later run find it. */
export const MOCKUP_MARK = '<!-- design-mockup -->';
/** The widths a page is judged at: desktop and phone (the phone width is the one of the UI tester). */
export const WIDTHS = [1440, 390];
/** The review the designer leaves on a PR starts with this, so the next review finds it. */
export const REVIEW_START = '**designer:';

/** The rule numbers of the design guide, such as "D7.2". */
export const rulesOf = (guide) => new Set([...guide.matchAll(/\*\*(D\d+\.\d+)\*\*/g)].map((m) => m[1]));

const filled = (x) => typeof x === 'string' && x.trim().length > 0;

/**
 * Why a finding cannot reject the PR, or null when it can. A finding rejects only with a rule of the guide, the page,
 * one of the two widths and a screenshot. In a later review a new finding must be about a file changed since then.
 * @param {object} f a finding of the result
 * @param {{ rules: Set<string>, changedSince: string[]|null }} ctx changedSince is null in the first review
 */
export function whyRemark(f, { rules, changedSince }) {
  if (!rules.has(String(f.rule ?? '').trim())) return `names no rule of docs/design.md (${f.rule || 'none'})`;
  const missing = ['page', 'screenshot'].filter((k) => !filled(f[k]));
  if (missing.length) return `has no ${missing.join(' and ')}`;
  if (!WIDTHS.includes(Number(f.width))) return `names no width of ${WIDTHS.join(' or ')} px`;
  if (changedSince && !f.earlier && !changedSince.includes(f.file)) return `is new, and ${f.file || 'its file'} did not change since the last review`;
  return null;
}

/**
 * The verdict of a design review. The model's own `approve` does not count: the PR is rejected exactly when at least
 * one finding names rule, page, width and screenshot; everything else becomes a remark.
 * @returns {{ approve: boolean, findings: object[], remarks: string[], report: string }}
 */
export function judgeDesign(result, ctx) {
  const findings = [];
  const remarks = (result?.remarks ?? []).filter(filled);
  for (const f of result?.findings ?? []) {
    const why = whyRemark(f, ctx);
    if (why) remarks.push(`${f.rule ?? ''} ${f.page ?? ''}: ${f.problem ?? ''} (a remark: it ${why})`.trim());
    else findings.push(f);
  }
  const lines = [];
  if (findings.length) {
    lines.push('## Broken rules', '| Rule | Page | Width | Screenshot | Problem |', '| --- | --- | --- | --- | --- |',
      ...findings.map((f) => `| ${f.rule} | ${f.page} | ${f.width} px | ${f.screenshot} | ${String(f.problem ?? '').replaceAll('|', '\\|').replaceAll('\n', ' ')} |`));
  }
  if (remarks.length) lines.push('## Remarks (no reason to reject)', ...remarks.map((r) => `- ${r}`));
  return { approve: findings.length === 0, findings, remarks, report: lines.join('\n') };
}

/**
 * The last design review of a PR by the agents, from GitHub's list of reviews (oldest first): its commit and text.
 * A later review checks the points of this one, and judges new things only in the files changed since its commit.
 */
export function lastDesignReview(reviews, bot) {
  const own = reviews.filter((r) => r.user?.login === bot && (r.body ?? '').startsWith(REVIEW_START));
  const last = own.at(-1);
  return last ? { commit: last.commit_id, body: last.body } : null;
}

/** The newest mockup on a ticket, from its comments (oldest first). */
export function mockupOf(comments, bot) {
  return comments.findLast((c) => c.user?.login === bot && (c.body ?? '').startsWith(MOCKUP_MARK))?.body ?? null;
}

/** The comment with the mockup that the designer returned (schema `mockup`). */
export function mockupComment(result) {
  const parts = [MOCKUP_MARK, `**Mockup by \`designer\`** for the frontend developer: build the page like this, with the rules of \`docs/design.md\`.`];
  parts.push(`## Purpose\n${result.purpose.trim()}`);
  parts.push(`## Desktop (${WIDTHS[0]} px)\n\`\`\`text\n${result.desktop.trimEnd()}\n\`\`\``);
  parts.push(`## Phone (${WIDTHS[1]} px)\n\`\`\`text\n${result.phone.trimEnd()}\n\`\`\``);
  parts.push(`## Description\n${result.description.trim()}`);
  if (result.rules?.length) parts.push(`## Rules that matter most here\n${result.rules.map((r) => `- ${r}`).join('\n')}`);
  return parts.join('\n\n');
}
