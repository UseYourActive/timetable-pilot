// The solver results quoted in 4.4 and appendix Б equal the recorded runs in thesis/data (#666).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const read = (file) => readFileSync(new URL(`../../thesis/${file}`, import.meta.url), "utf8");

/** The run that screens.mjs records below the list of pictures. */
function picturedRun(text) {
  const field = (name) => text.match(new RegExp(`^${name}: (.+)$`, "m"))?.[1];
  const rules = [...text.matchAll(/^hard rule: (R\d+) .+, (\d+) matches, -(\d+)hard/gm)].map(([, rule, matches, hard]) => ({ rule, matches: Number(matches), hard: Number(hard) }));
  const causes = [...text.matchAll(/^ {2}cause: \S+ \S+ (\S+): (\d+) задочни занятия, .+ са (\d+)$/gm)].map(([, name, classes, blocks]) => `${name} ${classes}/${blocks}`);
  return { pictures: text.match(/^thesis\/diagrams\/4\.4-.+\.png$/gm) ?? [], commit: field("commit"), seconds: field("seconds"), score: field("score"), rules, teachers: [...new Set(causes)].sort() };
}

const run = picturedRun(read("data/4.4-screens.txt"));

test("4.4-screens.txt: 17 pictures and one complete run, whose rules add up to its hard score", () => {
  assert.equal(new Set(run.pictures).size, 17);
  for (const picture of run.pictures) assert.ok(existsSync(new URL(`../../${picture}`, import.meta.url)), picture);
  assert.match(run.commit, /^[0-9a-f]{40}$/);
  assert.match(run.seconds, /^\d+$/);
  assert.ok(run.rules.length > 0 && run.teachers.length > 0);
  assert.equal(run.rules.reduce((sum, r) => sum + r.hard, 0), Number(run.score.match(/^-(\d+)hard\/-?\d+soft$/)[1]));
});

test("4.4: the explanation names the score, the broken hard rules and the teachers of the pictured run", () => {
  const chapter = read("chapters/4.4-user-interface.md");
  const start = chapter.indexOf("{#fig:ui-explanation}");
  const text = chapter.slice(start, chapter.indexOf("\n![", start));
  assert.ok(text.includes(`\`${run.score}\``), run.score);
  const rules = [...text.matchAll(/(R\d+) \((1(?= нарушение\))|\d+(?= нарушения\))) нарушени[ея]\)/g)].map(([, rule, matches]) => `${rule} ${matches}`);
  assert.deepEqual(rules, run.rules.map((r) => `${r.rule} ${r.matches}`));
  const teachers = [...text.matchAll(/([А-Я][а-я]+) има (\d+) занятия при (\d+) свободни блока/g)].map(([, name, classes, blocks]) => `${name} ${classes}/${blocks}`);
  assert.deepEqual(teachers.sort(), run.teachers);
});

test("appendix Б: the score is the newest recorded 30 s run, with its date and commit", () => {
  const scores = [...read("chapters/Б-manual.md").matchAll(/`(-\d+hard\/-\d+soft)`/g)].map((m) => m[1]);
  const runs = [...read("data/Б-manual-run.txt").matchAll(/^30 s run of (\d{4}-\d\d-\d\d)\S* on commit ([0-9a-f]{7,40}): (-\d+hard\/-\d+soft), /gm)];
  assert.ok(runs.length > 0);
  assert.deepEqual(scores, [runs.at(-1)[3]]);
});
