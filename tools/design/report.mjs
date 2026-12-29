// Turns the findings of the design scan (scan.mjs) into the comment on the pull request and into GitHub
// annotations (#217). Pure functions, so the translation is unit tested without a browser (report.test.mjs).
import { VERDICTS } from './rules.mjs';

/** The first line of the one comment that the workflow keeps up to date. */
export const MARKER = '<!-- design-scan -->';

/** Keeps a finding's text on one line of a table cell. */
const cell = (text) => String(text ?? '').replace(/\s+/g, ' ').replace(/[\\|]/g, '\\$&').trim();

/**
 * One row per rule: how often it fired, on which pages and widths, an example, and its verdict.
 * @param {{ page: string, role: string, viewport: string, findings: { antipattern: string, name: string, snippet?: string, selector?: string }[] }[]} results
 * @param {Record<string, { verdict: string, reason: string }>} verdicts
 */
export function byRule(results, verdicts = VERDICTS) {
  const rules = new Map();
  for (const { page, role, viewport, findings } of results) {
    for (const f of findings) {
      const rule = rules.get(f.antipattern) ?? {
        id: f.antipattern,
        name: f.name,
        count: 0,
        where: new Set(),
        example: `${f.snippet ?? ''}${f.selector ? ` (${f.selector})` : ''}`,
        verdict: verdicts[f.antipattern]?.verdict ?? 'new',
        reason: verdicts[f.antipattern]?.reason ?? '',
      };
      rule.count += 1;
      rule.where.add(`${page} (${role}, ${viewport})`);
      rules.set(f.antipattern, rule);
    }
  }
  return [...rules.values()].sort((a, b) => a.verdict.localeCompare(b.verdict) || b.count - a.count || a.id.localeCompare(b.id));
}

/**
 * The findings that keep a pull request from merging: those of rules with the verdict "block" (#446).
 * @param {Parameters<typeof byRule>[0]} results
 * @param {Parameters<typeof byRule>[1]} verdicts
 */
export function blocking(results, verdicts = VERDICTS) {
  return results.flatMap(({ findings }) => findings.filter((f) => verdicts[f.antipattern]?.verdict === 'block'));
}

/**
 * Why the step "Gate" of the job `design` fails; empty when the scan ran and no blocking rule found anything.
 * @param {{ results?: Parameters<typeof byRule>[0], crash?: string | null, verdicts?: Parameters<typeof byRule>[1] }} scan
 * @returns {string[]}
 */
export function gateProblems({ results = [], crash = null, verdicts = VERDICTS }) {
  const problems = [];
  if (crash) problems.push(`the scan could not run: ${crash}`);
  else if (!results.length) problems.push('the scan produced no page view');
  for (const r of byRule(results, verdicts).filter((x) => x.verdict === 'block')) {
    problems.push(`${r.id} blocks: ${r.count}× on ${[...r.where].join('; ')}. ${r.example}`);
  }
  return problems;
}

/**
 * The Markdown of the pull request comment. Rules with the verdict "off" are only counted.
 * @param {{ results: Parameters<typeof byRule>[0], crash?: string | null, verdicts?: Parameters<typeof byRule>[1] }} scan
 */
export function comment({ results, crash = null, verdicts = VERDICTS }) {
  const lines = [MARKER, '## Design check of the rendered pages', ''];
  if (crash) {
    lines.push(
      `> [!WARNING]`,
      `> The detector could not scan the pages: ${cell(crash)}`,
      `> The pull request cannot merge until the scan runs; the log of the job "design" shows the details.`,
      '',
    );
  }
  const rules = byRule(results, verdicts);
  const shown = rules.filter((r) => r.verdict !== 'off');
  const off = rules.filter((r) => r.verdict === 'off');
  const stops = rules.filter((r) => r.verdict === 'block');
  const scanned = results.length;
  if (!crash || scanned) {
    if (stops.length) {
      const found = stops.map((r) => `\`${r.id}\` ${r.count}× on ${cell([...r.where].join(', '))}`).join('; ');
      lines.push(`**The pull request cannot merge:** ${found}.`, '');
    }
    let verdict = 'Nothing blocks the pull request.';
    if (stops.length) verdict = 'Every rule without the verdict *block* is a hint.';
    else if (!scanned) verdict = 'The pull request cannot merge without a scan.';
    lines.push(`${scanned} page views scanned (desktop 1280 px and phone 390 px). ${verdict}`, '');
  }
  if (shown.length) {
    lines.push('| Rule | Verdict | Found | Where | Example |', '| --- | --- | --- | --- | --- |');
    for (const r of shown) {
      lines.push(`| \`${r.id}\` ${cell(r.name)} | ${r.verdict} | ${r.count} | ${cell([...r.where].join(', '))} | ${cell(r.example)} |`);
    }
    lines.push('');
  } else if (scanned) {
    lines.push('No rule that is switched on found anything.', '');
  }
  if (off.length) {
    lines.push(`Switched off (docs/quality/Q009-design-detector.md): ${off.map((r) => `\`${r.id}\` ${r.count}`).join(', ')}.`, '');
  }
  return `${lines.join('\n')}\n`;
}

/** Escapes the data of a workflow command (GitHub "workflow commands": %, CR, LF; properties also : and ,). */
const data = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const property = (s) => data(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

/**
 * One annotation per rule that is not switched off: an error for a blocking rule, a warning for the others and for a
 * crash. Annotations never fail a job; the step "Gate" does (gateProblems).
 * @param {{ results: Parameters<typeof byRule>[0], crash?: string | null, verdicts?: Parameters<typeof byRule>[1] }} scan
 */
export function annotations({ results, crash = null, verdicts = VERDICTS }) {
  const out = [];
  if (crash) out.push(`::warning title=${property('Design scan could not run')}::${data(crash)}`);
  for (const r of byRule(results, verdicts).filter((x) => x.verdict !== 'off')) {
    const level = r.verdict === 'block' ? 'error' : 'warning';
    out.push(`::${level} title=${property(`Design: ${r.id} (${r.verdict})`)}::${data(`${r.name}: ${r.count}× on ${[...r.where].join('; ')}. ${r.example}`)}`);
  }
  return out;
}

// `node tools/design/report.mjs --crash "<why>"`: the report when the scan itself never started (job `design` of ci.yml).
// `node tools/design/report.mjs --gate`: ends with 1 when design-scan/findings.json is missing or has a reason to block.
if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  const { mkdirSync, readFileSync, writeFileSync } = await import('node:fs');
  if (process.argv.includes('--gate')) {
    let problems;
    try {
      problems = gateProblems(JSON.parse(readFileSync('design-scan/findings.json', 'utf8')));
    } catch (error) {
      problems = [`design-scan/findings.json cannot be read, so nothing was checked: ${error.message}`];
    }
    for (const problem of problems) console.error(`Design gate: ${problem}`);
    if (problems.length) process.exitCode = 1;
    else console.log('Design gate: the pages were scanned and no blocking rule found anything.');
  } else {
    const at = process.argv.indexOf('--crash');
    const crash = (at > 0 && process.argv[at + 1]) || 'unknown';
    mkdirSync('design-scan', { recursive: true });
    writeFileSync('design-scan/report.md', comment({ results: [], crash }));
    for (const line of annotations({ results: [], crash })) console.log(line);
  }
}
