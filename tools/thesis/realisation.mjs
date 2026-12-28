#!/usr/bin/env node
// The table of section 4.5 (#115): every requirement of thesis/requirements.json with the module and the interface
// that fulfil it, from thesis/data/4.5-realisation.json. Without arguments it checks that the table in the chapter
// is up to date; --write writes it between <!-- realisation:table --> and <!-- /realisation:table -->.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CHAPTER = join(root, 'thesis', 'chapters', '4.5-tasks.md');
const START = '<!-- realisation:table -->';
const END = '<!-- /realisation:table -->';

export function load() {
  return {
    requirements: JSON.parse(readFileSync(join(root, 'thesis', 'requirements.json'), 'utf8')),
    realisation: JSON.parse(readFileSync(join(root, 'thesis', 'data', '4.5-realisation.json'), 'utf8')),
  };
}

/** Every requirement, withdrawn ones included, in the order of 3.1. */
export function requirementIds(requirements) {
  return [...requirements.functional, ...requirements.nonfunctional].map((r) => ({ id: r.id, title: r.title, withdrawn: r.withdrawn }));
}

/** Errors: a requirement without a row, or a row without a requirement. */
export function validate(requirements, realisation) {
  const ids = requirementIds(requirements).map((r) => r.id);
  return [
    ...ids.filter((id) => !realisation[id] && !requirementIds(requirements).find((r) => r.id === id).withdrawn).map((id) => `${id}: no row in thesis/data/4.5-realisation.json`),
    ...Object.keys(realisation).filter((id) => !ids.includes(id)).map((id) => `${id}: not a requirement of thesis/requirements.json`),
  ];
}

export function table(requirements, realisation) {
  const rows = requirementIds(requirements).map(({ id, title, withdrawn }) => {
    const [module, how, state] = realisation[id] ?? ['–', '–', withdrawn ? 'оттеглено' : 'няма данни'];
    return `| ${id} | ${title} | ${module} | ${how} | ${state} |`;
  });
  return ['| Изискване | Наименование | Модул | Реализация | Състояние |', '| --- | --- | --- | --- | --- |', ...rows].join('\n');
}

export function render(text, generated) {
  const a = text.indexOf(START);
  const b = text.indexOf(END);
  if (a < 0 || b < a) throw new Error(`${CHAPTER}: markers ${START} and ${END} missing`);
  return `${text.slice(0, a + START.length)}\n${generated}\n${text.slice(b)}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { requirements, realisation } = load();
  const errors = validate(requirements, realisation);
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
  const text = readFileSync(CHAPTER, 'utf8');
  const next = render(text, table(requirements, realisation));
  if (process.argv.includes('--write')) writeFileSync(CHAPTER, next);
  else if (next !== text) {
    console.error(`${CHAPTER}: the table is out of date; run node tools/thesis/realisation.mjs --write`);
    process.exit(1);
  }
  console.log(`${requirementIds(requirements).length} requirements in the table of 4.5`);
}
