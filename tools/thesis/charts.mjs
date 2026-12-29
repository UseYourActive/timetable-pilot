// Figures of chapter 2 and the score chart of 4.3, made again from the files of the repository.
//   node tools/thesis/charts.mjs            writes thesis/diagrams/2.*.svg and 4.3-score-run.svg and, with @resvg/resvg-js, the .png beside them
//   node tools/thesis/charts.mjs --numbers  prints only the numbers that the text quotes
// The PNG needs `npm install --prefix ~/.cache/thesis-resvg @resvg/resvg-js` (or the package on the module path); the SVG does not.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { homedir } from "node:os";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = join(ROOT, "thesis", "diagrams");

/** Same tests as tools/umo/analyze.py, so that the numbers equal those of docs/reference/umo-analysis.txt. */
const fullTime = (sheet) => !sheet.name.includes("задочно");
const ODD = /нечет|неч\./i;
const EVEN = /(?<!не)четна|(?<!не)чет\./i;
const RANGE = /\(\d+\s*-\s*\d+\s*с/;
export const WEEKDAYS = ["понеделник", "вторник", "сряда", "четвъртък", "петък"];

/** Cells of the full-time sheets of `cells.json`, counted by weekday and starting academic hour. */
export function classesByHour(sheets) {
  const hours = Math.max(11, ...sheets.filter(fullTime).flatMap((s) => s.cells.map((c) => c.startHour)));
  const grid = WEEKDAYS.map(() => Array(hours).fill(0));
  let total = 0;
  for (const sheet of sheets.filter(fullTime)) {
    for (const cell of sheet.cells) {
      const day = WEEKDAYS.indexOf(cell.day);
      if (day < 0) continue;
      grid[day][cell.startHour - 1]++;
      total++;
    }
  }
  const perDay = grid.map((row) => row.reduce((a, b) => a + b, 0));
  const perHour = grid[0].map((_, h) => grid.reduce((a, row) => a + row[h], 0));
  return { grid, total, perDay, perHour };
}

/**
 * Full-time cells by week rhythm, counted as tools/umo/analyze.py does: a cell with an odd and an even half
 * counts in both; `every` are the cells with none of the three marks.
 */
export function weekRhythm(sheets) {
  const counts = { every: 0, odd: 0, even: 0, range: 0, cells: 0 };
  for (const sheet of sheets.filter(fullTime)) {
    for (const cell of sheet.cells) {
      counts.cells++;
      const odd = ODD.test(cell.text), even = EVEN.test(cell.text), range = RANGE.test(cell.text);
      counts.odd += odd;
      counts.even += even;
      counts.range += range;
      if (!odd && !even && !range) counts.every++;
    }
  }
  return counts;
}

/** The benchmark of one class per constraint in Q001: seconds for a fixed budget, two runs before and after. */
export function constraintBenchmark(text) {
  const m = /budget of ([\d,]+) score calculations.*?reach (\S+?) \(.*?in (\d+) s \/ (\d+) s before and (\d+) s \/ (\d+) s after/s.exec(text);
  if (!m) throw new Error("the benchmark sentence of Q001 was not found");
  return { budget: Number(m[1].replace(/,/g, "")), score: m[2], before: [Number(m[3]), Number(m[4])], after: [Number(m[5]), Number(m[6])] };
}

// ---- SVG ------------------------------------------------------------------------------------------
// One unit is a quarter millimetre at printed size: the width of 640 fills the 159 mm of the text.
export const FONT = "DejaVu Sans";
export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function svg(width, height, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${FONT}" font-size="13">\n<rect width="${width}" height="${height}" fill="#ffffff"/>\n${body}\n</svg>\n`;
}

/** Text with lines split at `\n`, centred on x unless `anchor` says otherwise. */
export function text(x, y, value, { size = 13, anchor = "middle", weight = "normal", fill = "#1a1a1a", lineHeight = 1.25 } = {}) {
  const lines = String(value).split("\n");
  const first = y - ((lines.length - 1) * size * lineHeight) / 2;
  return lines
    .map((line, i) => `<text x="${x}" y="${(first + i * size * lineHeight).toFixed(1)}" font-size="${size}" text-anchor="${anchor}" dominant-baseline="central" font-weight="${weight}" fill="${fill}">${esc(line)}</text>`)
    .join("\n");
}

function box(x, y, w, h, label, { fill = "#eef3fa", stroke = "#2f5d8a", size = 13, weight = "normal", radius = 4 } = {}) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>\n${text(x + w / 2, y + h / 2, label, { size, weight })}`;
}

const MARKER = `<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#333"/></marker></defs>`;
const arrow = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#333" stroke-width="1.3" marker-end="url(#arrow)"/>`;
export const OWN = "Собствена фигура";

/** Heat map of classes by weekday and starting hour. */
/** hsl(212, 60%, light%) as hex: LibreOffice draws an SVG colour written as hsl() black. */
export function blue(light) {
  const l = light / 100;
  const a = 0.6 * Math.min(l, 1 - l);
  const channel = (n) => {
    const k = (n + 212 / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

export function heatmapSvg({ grid, perDay }) {
  const left = 112, top = 46, cw = 44, ch = 40;
  const max = Math.max(...grid.flat());
  const hours = grid[0].length;
  const parts = [];
  for (let h = 0; h < hours; h++) {
    parts.push(text(left + h * cw + cw / 2, top - 26, `${h + 1}`, { size: 12, weight: "bold" }));
    parts.push(text(left + h * cw + cw / 2, top - 10, `${h + 7}:15`, { size: 11 }));
  }
  grid.forEach((row, d) => {
    parts.push(text(left - 8, top + d * ch + ch / 2, WEEKDAYS[d], { anchor: "end", size: 13 }));
    row.forEach((value, h) => {
      const t = value / max;
      const light = Math.round(97 - t * 62);
      parts.push(`<rect x="${left + h * cw}" y="${top + d * ch}" width="${cw - 2}" height="${ch - 2}" fill="${blue(light)}"/>`);
      parts.push(text(left + h * cw + cw / 2 - 1, top + d * ch + ch / 2 - 1, value, { size: 12, fill: light < 55 ? "#ffffff" : "#1a1a1a" }));
    });
    parts.push(text(left + hours * cw + 8, top + d * ch + ch / 2, `${perDay[d]}`, { anchor: "start", size: 12, weight: "bold" }));
  });
  parts.push(text(left + hours * cw + 8, top - 18, "общо", { anchor: "start", size: 11 }));
  const bottom = top + grid.length * ch;
  parts.push(text(left + (hours * cw) / 2, bottom + 16, "начален академичен час и началото му", { size: 12 }));
  parts.push(text(left, bottom + 36, `${OWN} по данните от umo.tu-varna.bg, изтеглени на 13.12.2026 г.`, { anchor: "start", size: 11, fill: "#555" }));
  return svg(640, bottom + 50, parts.join("\n"));
}
const total = (a) => a.reduce((x, y) => x + y, 0);

/** Horizontal bars of the week rhythm. */
export function rhythmSvg(counts) {
  const rows = [
    ["без означение (всяка седмица)", counts.every],
    ["нечетна седмица", counts.odd],
    ["четна седмица", counts.even],
    ["период от седмици, напр. „(1-7с.)“", counts.range],
  ];
  const left = 270, top = 14, bh = 30, gap = 12, width = 260;
  const max = Math.max(...rows.map((r) => r[1]));
  const sum = counts.cells;
  const parts = rows.map(([label, value], i) => {
    const y = top + i * (bh + gap);
    const w = Math.max(2, (value / max) * width);
    const share = ((100 * value) / sum).toFixed(1).replace(".", ",");
    return [
      text(left - 10, y + bh / 2, label, { anchor: "end" }),
      `<rect x="${left}" y="${y}" width="${w.toFixed(1)}" height="${bh}" fill="${i === 0 ? "#9fb7d1" : "#2f5d8a"}"/>`,
      text(left + w + 8, y + bh / 2, `${value} (${share} %)`, { anchor: "start", size: 12 }),
    ].join("\n");
  });
  const bottom = top + rows.length * (bh + gap);
  parts.push(text(left, bottom + 8, `${OWN}; дял от ${sum} клетки на редовното обучение; клетка с две половини е и в двата реда`, { size: 11, fill: "#555" }).replace(`x="${left}"`, 'x="320"'));
  return svg(640, bottom + 24, parts.join("\n"));
}

/** Bars of the benchmark: seconds for the same number of score calculations. */
export function benchmarkSvg(bench) {
  const left = 180, top = 34, bh = 26, width = 360;
  const rows = [
    ["преди, изпълнение 1", bench.before[0]],
    ["преди, изпълнение 2", bench.before[1]],
    ["след, изпълнение 1", bench.after[0]],
    ["след, изпълнение 2", bench.after[1]],
  ];
  const max = 220;
  const parts = [text(320, 14, `Време за ${bench.budget.toLocaleString("de-DE").replace(/\./g, " ")} изчисления на оценката, s (по-малко е по-добре)`, { size: 12 })];
  rows.forEach(([label, value], i) => {
    const y = top + i * (bh + 10) + (i >= 2 ? 10 : 0);
    const w = (value / max) * width;
    parts.push(text(left - 10, y + bh / 2, label, { anchor: "end" }));
    parts.push(`<rect x="${left}" y="${y}" width="${w.toFixed(1)}" height="${bh}" fill="${i < 2 ? "#9fb7d1" : "#2f5d8a"}"/>`);
    parts.push(text(left + w - 8, y + bh / 2, `${value} s`, { anchor: "end", size: 12, weight: "bold", fill: i < 2 ? "#1a1a1a" : "#ffffff" }));
  });
  const axisY = top + 4 * (bh + 10) + 10;
  for (let s = 0; s <= max; s += 50) {
    const x = left + (s / max) * width;
    parts.push(`<line x1="${x}" y1="${top - 4}" x2="${x}" y2="${axisY}" stroke="#ccc" stroke-width="0.8"/>`);
    parts.push(text(x, axisY + 10, `${s}`, { size: 11 }));
  }
  parts.push(text(320, axisY + 32, `${OWN}; измерване от 25.12.2026 г. (docs/quality/Q001); и четирите достигат ${bench.score}`, { size: 11, fill: "#555" }));
  return svg(640, axisY + 46, parts.join("\n"));
}

/**
 * The recorded run of thesis/data/4.3-score-run.txt: one point per GET (seconds since POST, hard, soft)
 * and the score at the end of the construction heuristic from the server log quoted in the file.
 */
export function scoreRun(text) {
  const points = [];
  for (const line of text.split("\n")) {
    const m = /^(\d+(?:\.\d+)?) (SOLVING|SOLVED) (-?\d+)hard\/(-?\d+)soft (\d+)$/.exec(line.trim());
    if (m) points.push({ t: Number(m[1]), status: m[2], hard: Number(m[3]), soft: Number(m[4]) });
  }
  const ch = /Construction Heuristic phase \(0\) ended: time spent \((\d+)\), best score \((-?\d+)hard\/(-?\d+)soft\), move evaluation speed \(\d+\/sec\), step total \((\d+)\)/.exec(text);
  const ls = /Local Search phase \(1\) ended: time spent \((\d+)\), best score \((-?\d+)hard\/(-?\d+)soft\), move evaluation speed \((\d+)\/sec\), step total \((\d+)\)/.exec(text);
  const recorded = /Recorded (\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (!points.length || !ch || !ls || !recorded) throw new Error("score run not found");
  return {
    points,
    date: `${recorded[3]}.${recorded[2]}.${recorded[1]}`,
    construction: { ms: Number(ch[1]), hard: Number(ch[2]), soft: Number(ch[3]), steps: Number(ch[4]) },
    localSearch: { ms: Number(ls[1]), hard: Number(ls[2]), soft: Number(ls[3]), speed: Number(ls[4]), steps: Number(ls[5]) },
  };
}

/** Two panels over the same time axis: the hard and the soft part of the best score of a run. */
export function scoreRunSvg(run) {
  const left = 70, width = 540, ph = 150, gap = 46, top = 30;
  const tMax = Math.ceil(Math.max(...run.points.map((p) => p.t)) / 10) * 10;
  const xOf = (t) => left + (t / tMax) * width;
  const parts = [];
  const panel = (y0, key, label, step, colour) => {
    const values = run.points.map((p) => p[key]).concat(run.construction[key]);
    const lo = Math.floor(Math.min(...values) / step) * step;
    const yOf = (v) => y0 + ph - ((v - lo) / (0 - lo)) * ph;
    parts.push(text(left, y0 - 14, label, { anchor: "start", size: 12, weight: "bold" }));
    for (let v = lo; v <= 0; v += step) {
      parts.push(`<line x1="${left}" y1="${yOf(v).toFixed(1)}" x2="${left + width}" y2="${yOf(v).toFixed(1)}" stroke="#ddd" stroke-width="0.8"/>`);
      parts.push(text(left - 6, yOf(v), `${v}`, { anchor: "end", size: 11 }));
    }
    const ch = run.construction;
    const path = [[ch.ms / 1000, ch[key]], ...run.points.map((p) => [p.t, p[key]])]
      .map(([t, v], i) => `${i ? "L" : "M"}${xOf(t).toFixed(1)},${yOf(v).toFixed(1)}`).join(" ");
    parts.push(`<path d="${path}" fill="none" stroke="${colour}" stroke-width="2"/>`);
    parts.push(`<circle cx="${xOf(ch.ms / 1000).toFixed(1)}" cy="${yOf(ch[key]).toFixed(1)}" r="4" fill="#ffffff" stroke="${colour}" stroke-width="2"/>`);
    parts.push(`<rect x="${left}" y="${y0}" width="${width}" height="${ph}" fill="none" stroke="#999" stroke-width="0.8"/>`);
  };
  panel(top, "hard", "Задължителна част на оценката (0 = всички задължителни правила спазени)", 10, "#c0392b");
  panel(top + ph + gap, "soft", "Препоръчителна част на оценката (по-близо до 0 е по-добре)", 500, "#2f5d8a");
  const axisY = top + 2 * ph + gap;
  for (let t = 0; t <= tMax; t += 10) parts.push(text(xOf(t), axisY + 12, `${t}`, { size: 11 }));
  parts.push(text(left + width / 2, axisY + 30, "Време от стартирането, s; кръгът е краят на конструктивната евристика", { size: 11 }));
  parts.push(text(320, axisY + 48, `${OWN}; примерни данни, 60 s, запис от ${run.date} г. (thesis/data/4.3-score-run.txt)`, { size: 11, fill: "#555" }));
  return svg(640, axisY + 62, parts.join("\n"));
}

/** A part of an official sheet, magnified, with numbered marks explained in the text. */
export function cropSvg({ png, crop, marks, source }) {
  const [x, y, w, h] = crop;
  const scale = 640 / w;
  const height = Math.round(h * scale);
  const parts = [
    `<svg x="0" y="0" width="640" height="${height}" viewBox="${x} ${y} ${w} ${h}"><image width="${png.width}" height="${png.height}" xlink:href="data:image/png;base64,${png.data}"/></svg>`,
    `<rect x="0.5" y="0.5" width="639" height="${height - 1}" fill="none" stroke="#888"/>`,
  ];
  marks.forEach(([mx, my], i) => {
    const cx = (mx - x) * scale, cy = (my - y) * scale;
    parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="10" fill="#c0392b" stroke="#ffffff" stroke-width="1.5"/>`);
    parts.push(text(cx, cy, `${i + 1}`, { size: 12, weight: "bold", fill: "#ffffff" }));
  });
  parts.push(text(4, height + 12, source, { anchor: "start", size: 10, fill: "#555" }));
  return svg(640, height + 24, parts.join("\n"));
}

/** How the timetable comes into being today, as the published sources show it. */
export function planningSvg() {
  const parts = [MARKER];
  parts.push(box(10, 20, 150, 70, "Катедри и\nпреподаватели", { weight: "bold" }));
  parts.push(box(245, 20, 150, 70, "УМО, сектор\n„Планиране на\nучебната дейност“", { weight: "bold" }));
  parts.push(box(480, 20, 150, 70, "Сайт\numo.tu-varna.bg", { weight: "bold" }));
  // no source says how the perfokarty reach УМО: the link is drawn dashed and called an assumption
  parts.push(`<line x1="160" y1="55" x2="241" y2="55" stroke="#333" stroke-width="1.3" stroke-dasharray="5 3" marker-end="url(#arrow)"/>`);
  parts.push(text(202, 38, "перфокарти?", { size: 11 }));
  parts.push(arrow(395, 55, 478, 55));
  parts.push(text(437, 38, "публикува", { size: 11 }));
  parts.push(box(10, 130, 150, 92, "Перфокарта:\nдисциплина, вид,\nспециалност, курс,\nгрупа, седмици, зала", { fill: "#ffffff", size: 11 }));
  parts.push(box(245, 130, 150, 92, "седмичен учебен разпис\n+\nграфици на редовна\nи поправителна сесия", { fill: "#ffffff", size: 11 }));
  parts.push(box(480, 130, 150, 92, "298 разписа\nна 67 специалности;\n4 изпитни графика", { fill: "#ffffff", size: 11 }));
  for (const x of [85, 320, 555]) parts.push(`<line x1="${x}" y1="90" x2="${x}" y2="130" stroke="#888" stroke-dasharray="4 3"/>`);
  parts.push(box(480, 262, 150, 56, "Студенти,\nпреподаватели,\nпосетители", { size: 11 }));
  parts.push(arrow(555, 222, 555, 260));
  parts.push(text(545, 241, "четат", { size: 11, anchor: "end" }));
  parts.push(text(320, 336, `${OWN} по раздел 2.1; пунктирът е предположение: пътят на перфокартите до УМО`, { size: 11, fill: "#555" }));
  parts.push(text(320, 350, `и начинът на съставяне в УМО не са описани в нито един източник`, { size: 11, fill: "#555" }));
  return svg(640, 364, parts.join("\n"));
}

/** What each reviewed solution covers, after table 2.4. */
export const COVERAGE = {
  criteria: ["седмичен\nразпис", "изпитен\nграфик", "минимум\nдни между\nизпити", "четна и\nнечетна\nседмица", "обяснение\nна\nнарушенията", "български\nезик", "данни от\nперфо-\nкартите"],
  rows: [
    ["UniTime", ["да", "да", "?", "?", "частично", "?", "?"]],
    ["FET", ["да", "?", "–", "частично", "частично", "?", "?"]],
    ["aSc Timetables", ["да", "частично", "–", "?", "?", "не", "?"]],
    ["Untis", ["да", "?", "–", "?", "?", "?", "?"]],
    ["Timefold,\nSchool timetabling", ["да", "?", "–", "?", "платено", "–", "?"]],
    ["Предишен прототип", ["да", "не", "–", "да", "частично", "да", "не"]],
  ],
};
const COLOURS = { "да": "#2f7d4f", "частично": "#e0b84a", "платено": "#e0b84a", "не": "#c0392b", "?": "#d9d9d9", "–": "#ffffff" };
export function coverageSvg(data = COVERAGE) {
  // seven columns of 80 px: the longest header line („нарушенията“) is about 70 px wide at 10.5 px
  const width = 720, left = 150, top = 62, cw = 80, ch = 32;
  const parts = [];
  data.criteria.forEach((c, i) => parts.push(text(left + i * cw + cw / 2, top - 26, c, { size: 10.5 })));
  data.rows.forEach(([name, values], r) => {
    parts.push(text(left - 8, top + r * ch + ch / 2, name, { anchor: "end", size: name.includes("\n") ? 11 : 12 }));
    values.forEach((v, i) => {
      parts.push(`<rect x="${left + i * cw}" y="${top + r * ch}" width="${cw - 3}" height="${ch - 3}" fill="${COLOURS[v]}" stroke="#999" stroke-width="0.6"/>`);
      parts.push(text(left + i * cw + cw / 2 - 1.5, top + r * ch + ch / 2 - 1.5, v === "–" ? "" : v, { size: 11, fill: ["да", "не"].includes(v) ? "#ffffff" : "#1a1a1a" }));
    });
  });
  const bottom = top + data.rows.length * ch + 14;
  const legend = [["да", "да"], ["частично", "частично или с ограничение"], ["не", "не"], ["?", "не е посочено"], ["–", "неприложимо"]];
  let x = 20;
  for (const [key, label] of legend) {
    parts.push(`<rect x="${x}" y="${bottom}" width="14" height="14" fill="${COLOURS[key]}" stroke="#999" stroke-width="0.6"/>`);
    parts.push(text(x + 20, bottom + 7, label, { anchor: "start", size: 11 }));
    x += 30 + label.length * 6.6;
  }
  parts.push(text(width / 2, bottom + 32, `${OWN} по раздел 2.2 и таблици 2.3 и 2.4; „?“ означава, че прегледаният източник не казва нищо`, { size: 11, fill: "#555" }));
  return svg(width, bottom + 46, parts.join("\n"));
}

/** The three kinds of reviewed tools, and where each one stands on purpose and licence. */
export function kindsSvg() {
  const parts = [MARKER];
  parts.push(box(220, 10, 200, 40, "Инструменти за разписи", { weight: "bold" }));
  const kinds = [
    // FET describes itself as a program for a school, high school or university [@fet], so it is named under both kinds
    [10, "Системи за цял\nуниверситет", "UniTime\n(Apache 2.0, безплатна)\nFET – и за университет"],
    [225, "Програми за\nучилищни разписи", "FET (AGPL v3, безплатна)\naSc Timetables (платена)\nUntis (платена)"],
    [440, "Библиотеки за\nоптимизация", "Timefold Solver\n(Apache 2.0) с пример\nSchool timetabling"],
  ];
  for (const [x, kind, items] of kinds) {
    parts.push(arrow(320, 50, x + 95, 78));
    parts.push(box(x, 80, 190, 44, kind, { weight: "bold", size: 12 }));
    parts.push(box(x, 136, 190, 66, items, { fill: "#ffffff", size: 11 }));
  }
  parts.push(box(440, 218, 190, 50, "Предишен прототип\nна автора (Timefold)", { fill: "#ffffff", size: 11 }));
  parts.push(arrow(535, 202, 535, 216));
  parts.push(box(10, 218, 405, 50, "Нужно за ТУ-Варна: седмичен разпис и изпитни сесии,\nчетни и нечетни седмици, обяснение, перфокарти", { fill: "#fdf2e0", stroke: "#b7791f", size: 11 }));
  parts.push(text(320, 286, `${OWN} по раздел 2.2`, { size: 11, fill: "#555" }));
  return svg(640, 300, parts.join("\n"));
}

/** Where each reviewed solution stands on its purpose and its licence (table 2.3). */
export const POSITIONS = [
  // name, first and last column (0 library, 1 school, 2 university), row (0 open source, 1 paid)
  ["Timefold Solver,\nSchool timetabling", [0, 0], 0],
  // FET describes itself as a program for a school, high school or university [@fet]
  ["FET", [1, 2], 0],
  ["aSc Timetables", [1, 1], 1],
  ["Untis", [1, 1], 1],
  ["UniTime", [2, 2], 0],
];
/** The cells of the purpose and licence grid that no reviewed solution covers, as "column,row". */
export function emptyPositions(items = POSITIONS, columns = 3, rows = 2) {
  const used = new Set(items.flatMap(([, [from, to], r]) => Array.from({ length: to - from + 1 }, (_, k) => `${from + k},${r}`)));
  const empty = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) if (!used.has(`${c},${r}`)) empty.push(`${c},${r}`);
  return empty;
}
export function positionsSvg(items = POSITIONS) {
  const left = 120, top = 40, cw = 170, ch = 100, h = 34, gap = 8;
  const cols = ["библиотека\nза оптимизация", "училищен\nразпис", "университетски\nразпис"];
  const rows = ["отворен код,\nбезплатно", "платено"];
  const parts = [];
  cols.forEach((c, i) => parts.push(text(left + i * cw + cw / 2, top - 18, c, { size: 12, weight: "bold" })));
  rows.forEach((r, j) => {
    parts.push(text(left - 10, top + j * ch + ch / 2, r, { anchor: "end", size: 12, weight: "bold" }));
    cols.forEach((_, i) => parts.push(`<rect x="${left + i * cw}" y="${top + j * ch}" width="${cw - 4}" height="${ch - 4}" fill="#f6f6f6" stroke="#bbb"/>`));
  });
  // one slot per item in its row: a solution over two columns gets the lowest slot, so it lies under the others
  rows.forEach((_, r) => {
    const inRow = items.filter((item) => item[2] === r).sort((a, b) => (a[1][1] - a[1][0]) - (b[1][1] - b[1][0]));
    const slots = new Map();
    const levels = inRow.map(([, [from, to]]) => {
      const level = Math.max(...Array.from({ length: to - from + 1 }, (_, k) => slots.get(from + k) ?? 0));
      for (let c = from; c <= to; c++) slots.set(c, level + 1);
      return level;
    });
    const count = Math.max(0, ...slots.values());
    const total = count * h + (count - 1) * gap;
    inRow.forEach(([name, [from, to]], k) => {
      const y = top + r * ch + (ch - 4 - total) / 2 + levels[k] * (h + gap);
      parts.push(box(left + from * cw + 12, y, (to - from + 1) * cw - 28, h, name, { fill: "#ffffff", size: name.includes("\n") ? 10.5 : 12 }));
    });
  });
  for (const key of emptyPositions(items, cols.length, rows.length)) {
    const [c, r] = key.split(",").map(Number);
    const gx = left + c * cw + 12, gy = top + r * ch + 20;
    parts.push(`<rect x="${gx}" y="${gy}" width="${cw - 28}" height="${ch - 44}" fill="#fdf2e0" stroke="#b7791f" stroke-dasharray="5 3"/>`);
    parts.push(text(gx + (cw - 28) / 2, gy + (ch - 44) / 2, "няма разгледано\nрешение", { size: 11, fill: "#7a4f12" }));
  }
  const bottom = top + rows.length * ch;
  parts.push(text(320, bottom + 14, `${OWN} по таблица 2.3; предишният прототип не е включен, защото не е публикуван`, { size: 11, fill: "#555" }));
  return svg(640, bottom + 28, parts.join("\n"));
}

/** The aim broken down into the tasks of table 2.5 (З-1 … З-8). */
export const TASKS = [
  ["З-1", "анализ на официалните\nразписи и графици"],
  ["З-2", "импорт и седмичен\nразпис"],
  ["З-3", "редовна и поправителна\nизпитна сесия"],
  ["З-4", "настройка на правилата\nи обяснение"],
  ["З-5", "ръчна промяна и\nотменяне"],
  ["З-6", "публикуване, търсене,\nHTML и календар"],
  ["З-7", "модули, REST,\nудостоверяване, роли"],
  ["З-8", "автоматични\nтестове"],
];
export function aimSvg(tasks = TASKS) {
  const parts = [MARKER];
  parts.push(box(70, 8, 500, 58, "Цел: система, която по перфокартите генерира седмичния разпис\nи изпитните графици без нарушени задължителни правила,\nобяснява всяко нарушение и публикува резултата", { weight: "bold", size: 12, fill: "#fdf2e0", stroke: "#b7791f" }));
  const groups = [["данни и правила", 0, 1], ["планиране", 1, 4], ["резултат", 4, 6], ["основа", 6, 8]];
  const w = 150, gap = 10;
  groups.forEach(([label, from, to], g) => {
    const x = 5 + g * (w + gap);
    parts.push(arrow(320, 66, x + w / 2, 92));
    parts.push(box(x, 94, w, 26, label, { size: 12, weight: "bold" }));
    for (let i = from; i < to; i++) {
      const y = 132 + (i - from) * 58;
      parts.push(box(x, y, w, 50, `${tasks[i][0]}\n${tasks[i][1]}`, { fill: "#ffffff", size: 10.5 }));
    }
  });
  parts.push(text(320, 314, `${OWN} по таблица 2.5; групите са само за прегледност`, { size: 11, fill: "#555" }));
  return svg(640, 328, parts.join("\n"));
}

/** The chosen technologies in their layers (table 2.6). */
export function layersSvg() {
  const parts = [MARKER];
  const layer = (y, h, name) => {
    parts.push(`<rect x="4" y="${y}" width="632" height="${h}" fill="#f6f6f6" stroke="#bbb"/>`);
    parts.push(text(14, y + 12, name, { anchor: "start", size: 11, weight: "bold", fill: "#555" }));
  };
  layer(6, 70, "Клиент");
  parts.push(box(120, 22, 400, 46, "React 19, Material UI 9, TypeScript 5.9, Vite\nклиент, генериран от openapi.yaml", { size: 12 }));
  layer(84, 30, "Договор");
  parts.push(text(270, 99, "REST с JSON, описан в OpenAPI (openapi.yaml)", { size: 12 }));
  layer(122, 118, "Услуги");
  parts.push(box(16, 140, 140, 90, "Удостоверяване\nQuarkus\nпред Keycloak", { size: 12 }));
  parts.push(box(166, 140, 300, 90, "Сървър: Java 21, Quarkus 3.40\nTimefold Solver 1.35 (Constraint Streams)\nHibernate ORM с Panache, Flyway", { size: 12, weight: "bold" }));
  parts.push(box(476, 140, 150, 90, "Експорт\nHTML, iCalendar\n(RFC 5545), outbox", { size: 12 }));
  layer(248, 60, "Данни");
  parts.push(box(166, 262, 300, 36, "PostgreSQL", { size: 12 }));
  parts.push(arrow(316, 230, 316, 260));
  parts.push(`<path d="M 466 280 L 551 280 L 551 232" fill="none" stroke="#333" stroke-width="1.3" marker-end="url(#arrow)"/>`);
  parts.push(arrow(446, 68, 446, 138));
  // the browser calls /auth/login itself (ADR 0010); the export service reads the server over REST (ADR 0009)
  parts.push(arrow(140, 68, 100, 138));
  parts.push(`<path d="M 520 140 L 520 130 L 400 130 L 400 136" fill="none" stroke="#333" stroke-width="1.3" marker-end="url(#arrow)"/>`);
  parts.push(text(14, 322, "Всеки модул работи в собствен контейнер на Docker; Docker Compose ги стартира заедно.", { anchor: "start", size: 11 }));
  parts.push(text(320, 342, `${OWN} по таблица 2.6 и решенията 0001, 0004, 0006, 0007, 0009, 0010`, { size: 11, fill: "#555" }));
  return svg(640, 356, parts.join("\n"));
}

// ---- Files ----------------------------------------------------------------------------------------
function pngInfo(path) {
  const buffer = readFileSync(path);
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), data: buffer.toString("base64") };
}

const SHEETS = {
  "2.1-full-time-sheet": {
    file: "docs/reference/example-timetable.png",
    crop: [0, 0, 982, 602],
    // header, hours, subgroup rows, lecture over both subgroups, odd and even week, a class that ends at 12:45
    marks: [[690, 48], [140, 53], [40, 120], [620, 225], [785, 357], [511, 497]],
    source: "Източник: УМО, umo.tu-varna.bg, СИТ, III курс, група 1, изтеглен на 13.12.2026 г.; номерата са добавени",
  },
  "2.1-part-time-sheet": {
    file: "docs/reference/example-part-time-im-course-1-week-1.png",
    crop: [0, 0, 1003, 405],
    // header without stream, dates as rows, a block of three academic hours, the break at 13:15
    marks: [[705, 45], [55, 110], [185, 207], [553, 353]],
    source: "Източник: УМО, umo.tu-varna.bg, задочно, ИМ, I курс, група 1, изтеглен на 13.12.2026 г.; номерата са добавени",
  },
};

export function figures(root = ROOT) {
  const sheets = JSON.parse(readFileSync(join(root, "data/umo/zimen/cells.json"), "utf8"));
  const byHour = classesByHour(sheets);
  const rhythm = weekRhythm(sheets);
  const bench = constraintBenchmark(readFileSync(join(root, "docs/quality/Q001-solver-quality.md"), "utf8"));
  const run = scoreRun(readFileSync(join(root, "thesis/data/4.3-score-run.txt"), "utf8"));
  const files = {
    "2.1-planning-today": planningSvg(),
    "2.1-classes-by-hour": heatmapSvg(byHour),
    "2.1-week-rhythm": rhythmSvg(rhythm),
    "2.2-tool-kinds": kindsSvg(),
    "2.2-coverage": coverageSvg(),
    "2.2-positions": positionsSvg(),
    "2.4-aim-and-tasks": aimSvg(),
    "2.5-layers": layersSvg(),
    "2.5-constraint-classes": benchmarkSvg(bench),
    "4.3-score-run": scoreRunSvg(run),
  };
  for (const [name, sheet] of Object.entries(SHEETS)) files[name] = cropSvg({ ...sheet, png: pngInfo(join(root, sheet.file)) });
  return { files, numbers: { byHour, rhythm, bench, run } };
}

export async function loadResvg() {
  // the package on the module path, or installed by `npm install --prefix ~/.cache/thesis-resvg @resvg/resvg-js`
  for (const base of [import.meta.url, pathToFileURL(join(homedir(), ".cache/thesis-resvg/"))]) {
    try {
      return createRequire(base)("@resvg/resvg-js").Resvg;
    } catch {
      // try the next place
    }
  }
  return null;
}

async function main() {
  const { files, numbers } = figures();
  const { byHour, rhythm, bench, run } = numbers;
  console.log(`full-time cells ${byHour.total}; per day ${byHour.perDay.join(", ")}; per starting hour ${byHour.perHour.join(", ")}`);
  console.log(`week rhythm of ${rhythm.cells} cells: none ${rhythm.every}, odd ${rhythm.odd}, even ${rhythm.even}, range ${rhythm.range}`);
  console.log(`benchmark: ${bench.budget} calculations, before ${bench.before.join("/")} s, after ${bench.after.join("/")} s, ${bench.score}`);
  const last = run.points.at(-1);
  console.log(`score run: construction ${run.construction.hard}hard/${run.construction.soft}soft after ${run.construction.ms} ms in ${run.construction.steps} steps; local search ${run.localSearch.steps} steps; end ${last.hard}hard/${last.soft}soft at ${last.t} s`);
  if (process.argv.includes("--numbers")) return;
  const Resvg = await loadResvg();
  for (const [name, content] of Object.entries(files)) {
    if (!name.endsWith("-sheet")) writeFileSync(join(OUT, `${name}.svg`), content);
    if (Resvg) {
      const png = new Resvg(content, { fitTo: { mode: "width", value: 1920 }, font: { loadSystemFonts: true, defaultFontFamily: FONT } }).render().asPng();
      writeFileSync(join(OUT, `${name}.png`), png);
    }
  }
  console.log(Resvg ? `${Object.keys(files).length} figures written to thesis/diagrams` : "SVG written; install @resvg/resvg-js for the PNG");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
