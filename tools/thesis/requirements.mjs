// Checks the thesis requirements (thesis/requirements.json) and writes their tables into section 3.1.
//
//   node tools/thesis/requirements.mjs          check data, lock and chapter; exit 1 on any problem
//   node tools/thesis/requirements.mjs --write  also rewrite the generated parts of the chapter
//
// Rules: every annotation feature has a functional requirement; every requirement has all its fields;
// a number is never used twice and never removed (thesis/requirements.lock lists every number issued;
// a requirement that is no longer wanted stays in the data with `withdrawn` and the reason).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const FUNCTIONAL_FIELDS = ['id', 'title', 'features', 'useCase', 'actor', 'preconditions', 'input', 'result', 'exceptions', 'criterion'];
export const NONFUNCTIONAL_FIELDS = ['id', 'category', 'title', 'metric', 'target', 'environment', 'method', 'reason'];
export const CATEGORIES = ['Производителност', 'Сигурност', 'Надеждност', 'Използваемост', 'Съвместимост', 'Поддръжка'];
const ID = { functional: /^ФИ-\d{2}$/, nonfunctional: /^НФИ-\d{2}$/ };

const empty = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);

/** Returns the list of problems; empty when the data and the lock agree with the rules. */
export function validate(data, lock) {
  const errors = [];
  const seen = new Set();
  for (const kind of ['functional', 'nonfunctional']) {
    const fields = kind === 'functional' ? FUNCTIONAL_FIELDS : NONFUNCTIONAL_FIELDS;
    for (const [i, r] of (data[kind] ?? []).entries()) {
      const name = r.id ?? `${kind}[${i}]`;
      if (r.id !== undefined && !ID[kind].test(r.id)) errors.push(`${name}: number does not match ${ID[kind]}`);
      if (r.id !== undefined && seen.has(r.id)) errors.push(`${r.id}: number used twice`);
      seen.add(r.id);
      if (r.withdrawn !== undefined) {
        if (empty(r.withdrawn)) errors.push(`${name}: withdrawn needs a reason`);
        continue;
      }
      for (const f of fields) if (empty(r[f])) errors.push(`${name}: missing ${f}`);
      if (kind === 'functional') {
        for (const f of r.features ?? []) if (!data.features?.[f]) errors.push(`${name}: unknown feature ${f}`);
        if (r.useCase && !data.useCases?.[r.useCase]) errors.push(`${name}: unknown use case ${r.useCase}`);
        if (r.actor && !data.actors?.[r.actor]) errors.push(`${name}: unknown actor ${r.actor}`);
      } else if (r.category && !CATEGORIES.includes(r.category)) {
        errors.push(`${name}: unknown category ${r.category}`);
      }
    }
  }
  const active = (data.functional ?? []).filter((r) => r.withdrawn === undefined);
  for (const f of Object.keys(data.features ?? {})) {
    if (!active.some((r) => r.features?.includes(f))) errors.push(`${f}: no functional requirement`);
  }
  const activeNf = (data.nonfunctional ?? []).filter((r) => r.withdrawn === undefined);
  for (const c of CATEGORIES) {
    if (!activeNf.some((r) => r.category === c)) errors.push(`${c}: no non-functional requirement`);
  }
  for (const [id, uc] of Object.entries(data.useCases ?? {})) {
    for (const a of uc.actors ?? []) if (!data.actors?.[a]) errors.push(`${id}: unknown actor ${a}`);
  }
  const issued = new Set();
  for (const id of lock) {
    if (issued.has(id)) errors.push(`${id}: listed twice in the lock`);
    issued.add(id);
    if (!seen.has(id)) errors.push(`${id}: number was removed; keep it with "withdrawn"`);
  }
  for (const id of seen) if (id !== undefined && !issued.has(id)) errors.push(`${id}: new number, append it to thesis/requirements.lock`);
  return errors;
}

export function parseLock(text) {
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

const cell = (s) => String(s).replace(/[\\|]/g, '\\$&').replaceAll('\n', ' ');

function table(head, rows) {
  return [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');
}

/** The generated blocks of the chapter, by marker name. */
export function render(data) {
  const fi = data.functional.filter((r) => r.withdrawn === undefined);
  const nfi = data.nonfunctional.filter((r) => r.withdrawn === undefined);
  const byFeature = Object.entries(data.features).map(([f, text]) => [f, text, fi.filter((r) => r.features.includes(f)).map((r) => r.id).join(', ')]);
  const withdrawn = [...data.functional, ...data.nonfunctional].filter((r) => r.withdrawn !== undefined);
  const blocks = {};
  blocks.actors = table(['Участник', 'Описание'], Object.entries(data.actors));
  blocks['use-cases'] = table(['Случай', 'Наименование', 'Участници', 'Изисквания'],
    Object.entries(data.useCases).map(([id, uc]) => [id, uc.title, uc.actors.join(', '), fi.filter((r) => r.useCase === id).map((r) => r.id).join(', ')]));
  blocks.features = table(['Функция', 'Съдържание по анотацията', 'Функционални изисквания'], byFeature);
  blocks.functional = fi.map((r) => [
    `**${r.id} ${r.title}** (${r.features.join(', ')}; ${r.useCase})`,
    '',
    `- Участник: ${r.actor}.`,
    `- Предварителни условия: ${r.preconditions}`,
    `- Входни данни: ${r.input}`,
    `- Очакван резултат: ${r.result}`,
    `- Изключения: ${r.exceptions}`,
    `- Критерий за приемане: ${r.criterion}`,
  ].join('\n')).join('\n\n');
  blocks['nonfunctional-summary'] = table(['Изискване', 'Категория', 'Наименование', 'Целева стойност'], nfi.map((r) => [r.id, r.category, r.title, r.target]));
  blocks.nonfunctional = nfi.map((r) => [
    `**${r.id} ${r.title}** (${r.category})`,
    '',
    `- Показател: ${r.metric}.`,
    `- Целева стойност: ${r.target}.`,
    `- Среда: ${r.environment}.`,
    `- Метод за проверка: ${r.method}.`,
    `- Обосновка: ${r.reason}`,
  ].join('\n')).join('\n\n');
  blocks.withdrawn = withdrawn.length ? table(['Изискване', 'Причина'], withdrawn.map((r) => [r.id, r.withdrawn])) : 'Няма оттеглени изисквания.';
  return blocks;
}

/** Replaces the text between `<!-- requirements:NAME -->` and `<!-- /requirements:NAME -->`. */
export function fill(chapter, blocks) {
  const missing = [];
  let out = chapter;
  for (const [name, body] of Object.entries(blocks)) {
    const re = new RegExp(`(<!-- requirements:${name} -->)[\\s\\S]*?(<!-- /requirements:${name} -->)`);
    if (!re.test(out)) { missing.push(name); continue; }
    out = out.replace(re, (_, a, b) => `${a}\n${body}\n${b}`);
  }
  return { text: out, missing };
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const data = JSON.parse(readFileSync(join(root, 'thesis/requirements.json'), 'utf8'));
  const lock = parseLock(readFileSync(join(root, 'thesis/requirements.lock'), 'utf8'));
  const errors = validate(data, lock);
  const chapterPath = join(root, 'thesis/chapters/3.1-requirements.md');
  if (errors.length === 0) {
    const chapter = readFileSync(chapterPath, 'utf8');
    const { text, missing } = fill(chapter, render(data));
    for (const m of missing) errors.push(`chapter: marker requirements:${m} missing`);
    if (process.argv.includes('--write')) writeFileSync(chapterPath, text);
    else if (text !== chapter) errors.push('chapter: tables are out of date, run node tools/thesis/requirements.mjs --write');
  }
  for (const e of errors) console.error(e);
  if (errors.length) process.exit(1);
  console.log(`${data.functional.length} functional, ${data.nonfunctional.length} non-functional requirements: ok`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
