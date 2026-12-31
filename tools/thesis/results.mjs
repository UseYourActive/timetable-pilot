// Chapter 5: test cases, traceability and the charts made from stored measurements.
//
//   node tools/thesis/results.mjs           check thesis/test-cases.json against thesis/requirements.json; exit 1 on a problem
//   node tools/thesis/results.mjs --write   also rewrite the generated tables of chapter 5 and the charts 5-*.svg/.png
//
// Rules: every requirement that is not withdrawn has a test case `ТС-NN` or a reason why it was not tested;
// a test case names existing requirements, has all its fields and points to files of the repository.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FONT, OWN, loadResvg, svg, text } from './charts.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CASE_FIELDS = ['id', 'requirements', 'kind', 'preconditions', 'input', 'steps', 'expected', 'actual', 'status', 'evidence'];
export const STATUSES = ['изпълнено', 'частично', 'неизпълнено'];
const empty = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);

/** Problems of the test cases; empty when every active requirement has a case or a reason. */
export function validateCases(requirements, cases, exists = (p) => existsSync(join(ROOT, p))) {
  const errors = [];
  const active = [...requirements.functional, ...requirements.nonfunctional].filter((r) => r.withdrawn === undefined).map((r) => r.id);
  const known = new Set(active);
  const seen = new Set();
  for (const [i, c] of (cases.cases ?? []).entries()) {
    const name = c.id ?? `cases[${i}]`;
    if (c.id !== undefined && !/^ТС-\d{2}$/.test(c.id)) errors.push(`${name}: number does not match ТС-NN`);
    if (seen.has(c.id)) errors.push(`${name}: number used twice`);
    seen.add(c.id);
    for (const f of CASE_FIELDS) if (empty(c[f])) errors.push(`${name}: missing ${f}`);
    if (c.status !== undefined && !STATUSES.includes(c.status)) errors.push(`${name}: unknown status ${c.status}`);
    for (const r of c.requirements ?? []) if (!known.has(r)) errors.push(`${name}: unknown requirement ${r}`);
    for (const p of c.evidence ?? []) if (!exists(p)) errors.push(`${name}: evidence ${p} does not exist`);
  }
  for (const [id, reason] of Object.entries(cases.untested ?? {})) {
    if (!known.has(id)) errors.push(`${id}: reason for an unknown requirement`);
    if (empty(reason)) errors.push(`${id}: untested needs a reason`);
  }
  for (const id of active) {
    const tested = (cases.cases ?? []).some((c) => c.requirements?.includes(id));
    if (!tested && empty(cases.untested?.[id])) errors.push(`${id}: no test case and no reason why it was not tested`);
  }
  return errors;
}

/** Overall result of a requirement: the worst status of its cases, or `непроверено`. */
export function requirementStatus(id, cases) {
  const own = cases.cases.filter((c) => c.requirements.includes(id));
  if (!own.length) return 'непроверено';
  for (const s of ['неизпълнено', 'частично']) if (own.some((c) => c.status === s)) return s;
  return 'изпълнено';
}

const cell = (s) => String(s).replace(/[\\|]/g, '\\$&').replaceAll('\n', ' ');
const table = (head, rows) => [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');

/** The generated blocks of chapter 5, by marker name. */
export function renderCases(requirements, cases) {
  const active = [...requirements.functional, ...requirements.nonfunctional].filter((r) => r.withdrawn === undefined);
  const blocks = {};
  blocks.cases = cases.cases.map((c) => [
    `**${c.id} ${c.title ?? ''}**`.replace(' **', '**'),
    '',
    `- Проверявани изисквания: ${c.requirements.join(', ')}; вид: ${c.kind}.`,
    `- Предварителни условия: ${c.preconditions}`,
    `- Входни данни: ${c.input}`,
    `- Стъпки: ${c.steps}`,
    `- Очакван резултат: ${c.expected}`,
    `- Действителен резултат: ${c.actual}`,
    `- Статус: ${c.status}. Доказателство: ${c.evidence.map((p) => `\`${p}\``).join(', ')}.`,
  ].join('\n')).join('\n\n');
  blocks.untested = Object.keys(cases.untested ?? {}).length
    ? table(['Изискване', 'Причина да не е проверено'], Object.entries(cases.untested))
    : 'Всяко изискване има тестов случай.';
  blocks.trace = table(['Изискване', 'Проектно решение', 'Компонент', 'Тестов случай', 'Резултат'], active.map((r) => {
    const own = cases.cases.filter((c) => c.requirements.includes(r.id));
    const t = cases.trace?.[r.id] ?? {};
    return [r.id, t.decision ?? '–', t.component ?? '–', own.map((c) => c.id).join(', ') || '–', requirementStatus(r.id, cases)];
  }));
  return blocks;
}

/** Replaces the text between `<!-- results:NAME -->` and `<!-- /results:NAME -->`. */
export function fillResults(chapter, blocks) {
  let out = chapter;
  const found = [];
  for (const [name, body] of Object.entries(blocks)) {
    const re = new RegExp(`(<!-- results:${name} -->)[\\s\\S]*?(<!-- /results:${name} -->)`);
    if (!re.test(out)) continue;
    found.push(name);
    out = out.replace(re, (_, a, b) => `${a}\n${body}\n${b}`);
  }
  return { text: out, found };
}

// ---------- charts ----------

const BLUE = '#2f5d8a', LIGHT = '#9fb7d1', RED = '#c0392b';

/** Horizontal bars, one group per row with one bar per series; `values[row][series]`. */
export function barsSvg({ title, rows, series, values, unit = '', note, limit, max }) {
  const left = 190, width = 380, bh = 14, gapIn = 2, gapOut = 12, top = 52;
  const top0 = Math.max(...values.flat().map(Math.abs), limit ?? 0);
  const { max: scale, step } = niceAxis(max ?? top0);
  const groupH = series.length * (bh + gapIn) - gapIn;
  const parts = [text(320, 14, title, { size: 12, weight: 'bold' })];
  series.forEach((s, i) => {
    const x = 120 + i * 200;
    parts.push(`<rect x="${x}" y="28" width="14" height="12" fill="${[BLUE, LIGHT, RED][i]}"/>`);
    parts.push(text(x + 20, 34, s, { anchor: 'start', size: 11 }));
  });
  const axisY = top + rows.length * (groupH + gapOut) - gapOut + 6;
  for (let v = 0; v <= scale; v += step) {
    const x = left + (v / scale) * width;
    parts.push(`<line x1="${x}" y1="${top - 6}" x2="${x}" y2="${axisY}" stroke="#ddd" stroke-width="0.8"/>`);
    parts.push(text(x, axisY + 10, `${Math.round(v)}`, { size: 10 }));
  }
  const labels = [];
  rows.forEach((label, r) => {
    const y0 = top + r * (groupH + gapOut);
    parts.push(text(left - 8, y0 + groupH / 2, label, { anchor: 'end', size: 11 }));
    series.forEach((_, s) => {
      const v = values[r][s];
      const w = (Math.abs(v) / scale) * width;
      const y = y0 + s * (bh + gapIn);
      parts.push(`<rect x="${left}" y="${y}" width="${w.toFixed(1)}" height="${bh}" fill="${[BLUE, LIGHT, RED][s]}"/>`);
      const value = `${String(v).replace('.', ',')}${unit}`;
      labels.push(`<rect x="${(left + w + 2).toFixed(1)}" y="${y + 1}" width="${value.length * 6 + 4}" height="${bh - 2}" fill="#fff"/>`);
      labels.push(text(left + w + 4, y + bh / 2, value, { anchor: 'start', size: 10 }));
    });
  });
  if (limit !== undefined) {
    const x = left + (limit / scale) * width;
    parts.push(`<line x1="${x}" y1="${top - 6}" x2="${x}" y2="${axisY}" stroke="${RED}" stroke-width="1.5" stroke-dasharray="5,3"/>`);
  }
  // values last, on a white box, so that a grid or limit line never runs through a number
  parts.push(...labels);
  parts.push(text(320, axisY + 30, note, { size: 10, fill: '#555' }));
  return svg(640, axisY + 44, parts.join('\n'));
}

/** Axis end and grid step: the step is 1, 2 or 5 times a power of ten, at most five steps, so every label is a round number. */
export function niceAxis(v) {
  const top = Math.max(v, 1);
  for (let p = 1; ; p *= 10) {
    for (const m of [1, 2, 5]) {
      const step = m * p, n = Math.ceil(top / step);
      if (n <= 5) return { max: n * step, step };
    }
  }
}

const median = (a) => { const s = [...a].sort((x, y) => x - y), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** Share in per cent with one decimal. */
/**
 * Hard matches of a whole-university run: R6 costs one hard point per hour above the limit, every other hard rule one
 * point per match at the weights of SampleSolveRun, so the count is the hard score without R6 plus the R6 matches.
 */
export const hardMatches = (run) => run.r6 - run.hard + run.r6Matches;
export const percent = (part, whole) => Math.round((part / whole) * 1000) / 10;
const mutants = (p) => p.killed + p.timedOut + p.survived + p.noCoverage;
const spread = (a) => Math.max(...a) - Math.min(...a);

/** The two benchmark files of the sample (`benchmark.mjs run --out`): runs with seed, hard and soft. */
export function sampleSummary(files) {
  return files.map((f) => {
    const runs = f.runs.map((r) => ({ seed: r.seed, hard: r.hard, soft: r.soft, seconds: r.millis / 1000 }));
    return { label: f.label, runs, medianHard: median(runs.map((r) => r.hard)), medianSoft: median(runs.map((r) => r.soft)), spreadSoft: spread(runs.map((r) => r.soft)) };
  });
}

export function charts(m, samples) {
  const files = {};
  const sum = sampleSummary(samples);
  const seeds = sum[0].runs.map((r) => r.seed);
  files['5-sample-seeds'] = barsSvg({
    title: 'Примерни данни: препоръчителна оценка по зърно при 60 000 стъпки (по модул)',
    rows: seeds.map((s) => `зърно ${s}`),
    series: sum.map((s, i) => `изпълнение ${i + 1}`),
    values: seeds.map((_, i) => sum.map((s) => s.runs[i].soft)),
    note: `${OWN}; thesis/data/5-benchmark-sample-*.json; задължителна оценка по зърно: ${sum.map((s) => s.runs.map((r) => String(r.hard).replace('-', '−')).join(', ')).join(' и ')}`,
  });
  const u = m.university;
  const uSeeds = [...new Set(u.runs.map((r) => r.seed))];
  const pick = (seed, variant, k) => u.runs.find((r) => r.seed === seed && r.variant === variant)[k];
  files['5-university-hard'] = barsSvg({
    title: `Целият университет (${u.classes} занятия, ${u.limitSeconds} s): задължителна оценка (по модул)`,
    rows: uSeeds.map((s) => `зърно ${s}`),
    series: ['предишна версия', 'версия след #526'],
    values: uSeeds.map((s) => [pick(s, 'previous', 'hard'), pick(s, 'current', 'hard')]),
    note: `${OWN}; Q001, измервания #220 и #591 от 26 и 28.12.2026 г.; по-къса лента е по-добре`,
  });
  files['5-university-soft'] = barsSvg({
    title: `Целият университет (${u.limitSeconds} s): препоръчителна оценка по зърно (по модул)`,
    rows: uSeeds.map((s) => `зърно ${s}`),
    series: ['предишна версия', 'версия след #526'],
    values: uSeeds.map((s) => [pick(s, 'previous', 'soft'), pick(s, 'current', 'soft')]),
    note: `${OWN}; Q001, измервания #220 и #591 от 26 и 28.12.2026 г.; по-къса лента е по-добре`,
  });
  const o = m.official;
  const hard = o.rules.filter((r) => r.level === 'hard');
  files['5-official-hard'] = barsSvg({
    title: 'Официален и генериран разпис по едни и същи правила: задължителни',
    rows: hard.map((r) => `${r.spec} ${r.rule}`),
    series: ['официален', 'генериран'],
    values: hard.map((r) => [r.official, r.generated]),
    note: `${OWN}; брой нарушения; Q001, OfficialScoreRun от 31.12.2026 г. (#1003)`,
  });
  const soft = o.rules.filter((r) => r.level === 'soft');
  files['5-official-soft'] = barsSvg({
    title: 'Официален и генериран разпис: препоръчителни правила и прозорци',
    rows: [...soft.map((r) => `${r.spec} ${r.rule}`), 'R13 часове, преподаватели', 'R13 часове, подгрупи'],
    series: ['официален', 'генериран'],
    values: [...soft.map((r) => [r.official, r.generated]), [o.gapHours.teacher.official, o.gapHours.teacher.generated], [o.gapHours.subgroup.official, o.gapHours.subgroup.generated]],
    note: `${OWN}; брой съвпадения или часове; Q001, OfficialScoreRun от 31.12.2026 г. (#1003)`,
  });
  const e = m.exams;
  const days = ['0', '1', '2', '3', '4', '5', '6', '7+'];
  files['5-exam-days'] = barsSvg({
    title: 'Изпити: дни между изпитите на една група (двойки изпити)',
    rows: days.map((d) => `${d} дни`),
    series: [`редовна сесия (${e.regular.sittings} изпита)`],
    values: days.map((_, i) => [e.regular.daysApart[i]]),
    note: `${OWN}; Q006, OfficialExamSessionRun, ${e.regular.limitSeconds} s; минимумът е 4 дни`,
  });
  const l = m.load;
  files['5-load'] = barsSvg({
    title: `Натоварване до 400 читатели: 95-и перцентил, ms (граница ${l.limitMs} ms)`,
    rows: l.scenarios.map((s) => s.label),
    series: ['листове в паметта', 'преди промяната'],
    values: l.scenarios.map((s) => [s.p95Ms, l.before.p95Ms[s.name]]),
    limit: l.limitMs,
    unit: '',
    note: `${OWN}; docs/quality/load/2026-12-28-after-423.md и 2026-12-28.md; прекъснатата линия е границата`,
  });
  const v = m.view;
  files['5-view'] = barsSvg({
    title: `Скорост на изгледа (182 листа): медиана на ${v.runs} зареждания, ms`,
    rows: ['обикновен клиент', ...v.slowed.map((s) => s.label)],
    series: ['медиана'],
    values: [[v.medianMs], ...v.slowed.map((s) => [s.medianMs])],
    limit: v.limitMs,
    note: `${OWN}; Q005, frontend/e2e/q005-speed.spec.ts; прекъснатата линия е границата от 2 s`,
  });
  const c = m.coverage;
  files['5-coverage'] = barsSvg({
    title: 'Покритие на кода от автоматичните тестове, %',
    rows: c.modules.map((x) => x.label),
    series: ['редове', 'разклонения'],
    values: c.modules.map((x) => [percent(...x.lines), percent(...x.branches)]),
    limit: c.gate.lines,
    max: 100,
    note: `${OWN}; JaCoCo и Vitest, CI 52256369600 от 28.12.2026 г.; линията е прагът на JaCoCo (${c.gate.lines} %)`,
  });
  const mu = m.mutation;
  files['5-mutation'] = barsSvg({
    title: 'Мутационно тестване (PIT): дял на убитите мутанти по пакет, %',
    rows: mu.packages.map((x) => `${x.name.replace('.control', '').replace('.', ' / ')} (${mutants(x)})`),
    series: ['убити'],
    values: mu.packages.map((x) => [percent(x.killed + x.timedOut, mutants(x))]),
    limit: mu.gate,
    max: 100,
    note: `${OWN}; нощно изпълнение 52183575643; пакети *.control, в скоби броят мутанти`,
  });
  return files;
}

export function statusSvg(requirements, cases) {
  const kinds = [['функционални', requirements.functional], ['нефункционални', requirements.nonfunctional]];
  const names = ['изпълнено', 'частично', 'неизпълнено', 'непроверено'];
  const values = kinds.map(([, list]) => names.map((n) => list.filter((r) => r.withdrawn === undefined && requirementStatus(r.id, cases) === n).length));
  return barsSvg({
    title: 'Резултат по изисквания (брой)',
    rows: names,
    series: kinds.map(([k]) => k),
    values: names.map((_, i) => values.map((row) => row[i])),
    note: `${OWN}; thesis/test-cases.json и thesis/requirements.json`,
  });
}

function read(path) {
  return JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
}

async function main() {
  const requirements = read('thesis/requirements.json');
  const cases = read('thesis/test-cases.json');
  const errors = validateCases(requirements, cases);
  const files = ['thesis/chapters/5.3-test-cases.md', 'thesis/chapters/5.5-analysis.md'];
  const blocks = renderCases(requirements, cases);
  const write = process.argv.includes('--write');
  const found = new Set();
  for (const f of files) {
    if (!existsSync(join(ROOT, f))) continue;
    const before = readFileSync(join(ROOT, f), 'utf8');
    const { text: after, found: names } = fillResults(before, blocks);
    names.forEach((n) => found.add(n));
    if (write) writeFileSync(join(ROOT, f), after);
    else if (after !== before) errors.push(`${f}: tables are out of date, run node tools/thesis/results.mjs --write`);
  }
  for (const n of Object.keys(blocks)) if (!found.has(n)) errors.push(`chapter 5: marker results:${n} missing`);
  if (write && !errors.length) {
    const samples = ['thesis/data/5-benchmark-sample-1.json', 'thesis/data/5-benchmark-sample-2.json'].map(read);
    const figs = { ...charts(read('thesis/data/5-measurements.json'), samples), '5-requirements': statusSvg(requirements, cases) };
    const Resvg = await loadResvg();
    for (const [name, content] of Object.entries(figs)) {
      writeFileSync(join(ROOT, 'thesis/diagrams', `${name}.svg`), content);
      if (Resvg) writeFileSync(join(ROOT, 'thesis/diagrams', `${name}.png`), new Resvg(content, { fitTo: { mode: 'width', value: 1920 }, font: { loadSystemFonts: true, defaultFontFamily: FONT } }).render().asPng());
    }
    console.log(`${Object.keys(figs).length} charts written${Resvg ? '' : ' (SVG only; install @resvg/resvg-js for PNG)'}`);
  }
  for (const e of errors) console.error(e);
  if (errors.length) process.exit(1);
  console.log(`${cases.cases.length} test cases, ${Object.keys(cases.untested ?? {}).length} untested with reason: ok`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
