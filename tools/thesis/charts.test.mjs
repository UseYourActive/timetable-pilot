import assert from "node:assert/strict";
import { test } from "node:test";
import { brokenWords, lettersPerColumn } from "./check.mjs";
import {
  scoreRun,
  classesByHour, constraintBenchmark, COVERAGE, coverageSvg, emptyPositions, figures, heatmapSvg, kindsSvg, planningSvg, POSITIONS, positionsSvg, rhythmSvg, weekRhythm,
} from "./charts.mjs";

const cell = (day, startHour, text = "л. Математика - 212 Е") => ({ day, startHour, text });
const SHEETS = [
  {
    name: "СИТ",
    cells: [
      cell("понеделник", 3), cell("понеделник", 3, "(нечетна седмица) л.у. СИС - 302ТВ"), cell("вторник", 5, "(четна седм.) с.у. ПОС"),
      cell("петък", 11, "1а) УП-1ч. (1-7с.) - УПБ122, (8-15с.) - УПБ137"),
      cell("сряда", 7, "(неч. седмица) л.у. ИКТ / (чет. седмица) л.у. ИКТ"),
    ],
  },
  // part-time sheets are not counted, as in tools/umo/analyze.py
  { name: "СИТ-задочно", cells: [cell("понеделник", 1), cell("вторник", 1)] },
  // a cell on Saturday has no row in the heat map
  { name: "ИМ", cells: [cell("събота", 1)] },
];

test("classes by hour: full-time cells by weekday and starting hour", () => {
  const { grid, total, perDay, perHour } = classesByHour(SHEETS);
  assert.equal(total, 5);
  assert.deepEqual(perDay, [2, 1, 1, 0, 1]);
  assert.equal(grid[0][2], 2);
  assert.equal(grid[4][10], 1);
  assert.equal(perHour.length, 11);
  assert.deepEqual(perHour, [0, 0, 2, 0, 1, 0, 1, 0, 0, 0, 1]);
});

test("week rhythm: odd, even and ranges, a cell with two halves counts in both", () => {
  assert.deepEqual(weekRhythm(SHEETS), { every: 2, odd: 2, even: 2, range: 1, cells: 6 });
});

test("benchmark: the sentence of Q001 gives the budget, the score and the four times", () => {
  const text = "One class per constraint: at a fixed budget of 3,000,000 score calculations before and after both reach 0hard/-102soft (same search path), in 197 s / 189 s before and 200 s / 192 s after.";
  assert.deepEqual(constraintBenchmark(text), { budget: 3000000, score: "0hard/-102soft", before: [197, 189], after: [200, 192] });
  assert.throws(() => constraintBenchmark("no benchmark here"), /not found/);
});

test("charts show the numbers they are given", () => {
  const byHour = classesByHour(SHEETS);
  const heat = heatmapSvg(byHour);
  assert.match(heat, />2<\/text>/);
  assert.match(heat, /понеделник/);
  const rhythm = rhythmSvg(weekRhythm(SHEETS));
  assert.match(rhythm, /2 \(33,3%\)/);
  assert.match(rhythm, /дял от 6 клетки/);
  assert.match(positionsSvg(POSITIONS), /UniTime/);
});

test("positions: FET lies over school and university, the two empty cells are marked", () => {
  const fet = POSITIONS.find(([name]) => name === "FET");
  assert.deepEqual(fet[1], [1, 2]);
  assert.deepEqual(emptyPositions(), ["0,1", "2,1"]);
  const figure = positionsSvg();
  assert.equal((figure.match(/>няма разгледано</g) ?? []).length, 2);
  // the box of FET is two columns wide (2 × 170 − 28 px)
  assert.match(figure, /width="312"/);
});

test("coverage: no header line is wider than its column", () => {
  // DejaVu Sans averages about 0.62 em per Cyrillic letter; a column is 80 px and a header 10.5 px
  const lines = COVERAGE.criteria.flatMap((c) => c.split("\n"));
  for (const line of lines) assert.ok(line.length * 10.5 * 0.62 <= 80 - 6, `${line} is too wide`);
  assert.match(coverageSvg(), /width="720"/);
});

test("coverage: 18 of 42 cells are not stated, as the text of 2.2 says", () => {
  const cells = COVERAGE.rows.flatMap(([, values]) => values);
  assert.equal(cells.length, 42);
  assert.equal(cells.filter((v) => v === "?").length, 18);
  assert.equal((coverageSvg().match(/<rect /g) ?? []).length, 1 + 42 + 5);
});

test("figures of the repository: numbers equal those quoted in chapter 2", () => {
  const { files, numbers } = figures();
  assert.equal(numbers.byHour.total, 2567);
  assert.deepEqual(numbers.byHour.perDay, [512, 632, 581, 640, 202]);
  const h = numbers.byHour.perHour;
  assert.equal(h[2] + h[4] + h[6] + h[8], 2361);
  assert.equal(h[0] + h[2] + h[4] + h[6] + h[8] + h[10], 2495);
  assert.equal(Math.max(...numbers.byHour.grid.flat()), 181);
  assert.deepEqual(numbers.rhythm, { every: 2007, odd: 262, even: 248, range: 74, cells: 2567 });
  assert.deepEqual(numbers.bench.before, [197, 189]);
  assert.deepEqual(numbers.bench.after, [200, 192]);
  assert.equal(Object.keys(files).length, 12);
});

test("broken words: a word longer than its column is reported", () => {
  const room = lettersPerColumn(7);
  const long = "ж".repeat(room + 1);
  assert.deepEqual(brokenWords({ rows: [["а", "б", "в", "г", "д", "е", long]] }).words, [long]);
  assert.deepEqual(brokenWords({ rows: [["потребности", "непосочено"]] }).words, []);
});

test("tool kinds: FET is named under university systems and school programs, as in 2.2 and its positions figure", () => {
  const svg = kindsSvg();
  assert.match(svg, /FET – и за университет/);
  assert.match(svg, /FET \(AGPL v3, безплатна\)/);
  assert.equal(POSITIONS.find(([name]) => name === "FET")[1].join(), "1,2");
});

test("planning today: the hand-over of the perfokarty to УМО is drawn dashed and called an assumption", () => {
  const svg = planningSvg();
  assert.match(svg, /<line x1="160" y1="55" x2="241" y2="55"[^>]*stroke-dasharray/);
  assert.match(svg, /перфокарти\?/);
  assert.match(svg, /пунктирът е предположение/);
  assert.doesNotMatch(svg, /подписани/);
});

test("score run of 4.3: the recorded points and the phase ends of the server log", () => {
  const { numbers } = figures();
  const { run } = numbers;
  assert.deepEqual(run.construction, { ms: 1796, hard: -40, soft: -697, steps: 728 });
  assert.equal(run.localSearch.steps, 144083);
  const last = run.points.at(-1);
  assert.deepEqual([last.status, last.hard, last.soft], ["SOLVED", -6, -862]);
  for (let i = 1; i < run.points.length; i++) assert.ok(run.points[i].hard >= run.points[i - 1].hard, "the best hard score never falls");
  assert.throws(() => scoreRun("nothing"), /not found/);
});
