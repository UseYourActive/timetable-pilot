import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { brokenWords } from "./check.mjs";
import { columnRoom, columnWidths, TABLE_WIDTH, tableWords } from "./docx.mjs";
import {
  blue, scoreRun,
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
  assert.match(rhythm, /2 \(33,3 %\)/);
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
  const long = "ж".repeat(80);
  const rows = [[long, ...Array(8).fill("университет")]];
  const { column, room, words } = brokenWords({ rows });
  assert.ok(words.includes(long));
  assert.equal(column, 0);
  assert.equal(room, columnRoom(columnWidths(rows)[0]));
  assert.ok(room < 80, String(room));
  assert.deepEqual(brokenWords({ rows: [["потребности", "непосочено"]] }).words, []);
});

test("broken words: a word longer than 14 letters fits when the build gives its column the room", () => {
  const rows = [["№", "Предназначение"], ["1", "Производителност"]];
  assert.deepEqual(brokenWords({ rows }).words, []);
  assert.deepEqual(brokenWords({ rows }).rooms, [11, 49]);
  assert.deepEqual(brokenWords({ rows: [["а", "б", "в", "г", "д", "е", "ж".repeat(20)]] }).words, []);
});

test("broken words: a word of exactly the room of its column is kept, one letter more is broken", () => {
  // One column of 9026 twips with 240 twips of margins holds 62 letters of 140 twips.
  assert.equal(columnRoom(TABLE_WIDTH), 62);
  assert.deepEqual(brokenWords({ rows: [["ж".repeat(62)]] }).words, []);
  const over = "ж".repeat(63);
  assert.deepEqual(brokenWords({ rows: [[over]] }), { column: 0, room: 62, rooms: [62], words: [over] });
  // Two columns of 31 and 30 letters fill the page to 6 twips; 31 and 31 do not fit.
  assert.deepEqual(columnWidths([["ж".repeat(31), "ж".repeat(30)]]).map(columnRoom), [31, 30]);
  assert.deepEqual(brokenWords({ rows: [["ж".repeat(31), "ж".repeat(30)]] }).words, []);
  assert.equal(brokenWords({ rows: [["ж".repeat(31), "ж".repeat(31)]] }).words.length, 2);
});

test("broken words: code marks, emphasis and link targets are not letters, a dash splits a word", () => {
  assert.deepEqual(tableWords("`scripts/run.ps1` и **важно** [текст](https://example.org/a/very/long/path)"), ["scripts/run.ps1", "и", "важно", "[текст"]);
  assert.deepEqual(tableWords("клиент-сървър [@quarkus]"), ["клиент-", "сървър", "[1]"]);
  const code = "ж".repeat(62);
  assert.deepEqual(columnWidths([["`" + code + "`"]]), columnWidths([[code]]));
  assert.deepEqual(brokenWords({ rows: [["`" + code + "`"]] }).words, []);
  assert.deepEqual(brokenWords({ rows: [["**" + code + "**"]] }).words, []);
  assert.deepEqual(brokenWords({ rows: [["[" + "ж".repeat(60) + "](https://example.org/" + "a".repeat(80) + ")"]] }).words, []);
  const half = "ж".repeat(40);
  assert.deepEqual(columnWidths([[`${half}-${half}`]]), columnWidths([[`${half}- ${half}`]]));
  assert.deepEqual(brokenWords({ rows: [[`${half}-${half}`]] }).words, []);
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
  assert.deepEqual(run.construction, { ms: 1029, hard: -42, soft: -715, steps: 728 });
  assert.equal(run.localSearch.steps, 311438);
  const last = run.points.at(-1);
  assert.deepEqual([last.status, last.hard, last.soft], ["SOLVED", -10, -324]);
  for (let i = 1; i < run.points.length; i++) assert.ok(run.points[i].hard >= run.points[i - 1].hard, "the best hard score never falls");
  // the text of 4.3 quotes exactly the lines of the file
  const chapter = readFileSync(new URL("../../thesis/chapters/4.3-algorithms.md", import.meta.url), "utf8");
  const spaced = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, " ");
  const score = ({ hard, soft }) => `${hard}hard/${soft}soft`.replaceAll("-", "−");
  const { construction, localSearch } = run;
  for (const quoted of [
    `след ${(construction.ms / 1000).toFixed(2).replace(".", ",")} s със ${construction.steps} стъпки`,
    `Оценката след нея е ${score(construction)}`,
    `${spaced(localSearch.steps)} стъпки за 60 s при ${spaced(localSearch.speed)} пробвани хода в секунда`,
    score(localSearch),
    `до ${String(last.soft).replace("-", "−")} в края`,
  ]) assert.ok(chapter.includes(quoted), `4.3 says: ${quoted}`);
  assert.throws(() => scoreRun("nothing"), /not found/);
});

test("colours of the heatmap are written as hex, because LibreOffice draws hsl() black", () => {
  assert.equal(blue(100), "#ffffff");
  assert.equal(blue(50), "#337acc");
  assert.doesNotMatch(figures().files["2.1-classes-by-hour"], /hsl\(/);
});
