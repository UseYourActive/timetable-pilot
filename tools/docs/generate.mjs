// Generates docs pages from the code: the database diagram and the ADR/QDR indexes.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function erDiagram(sql) {
  const code = sql.replace(/--.*$/gm, '');
  const tables = new Map();
  const links = [];
  const column = (table, raw) => {
    const match = /^\s*(?:ADD\s+COLUMN\s+)?(\w+)\s+(\w+)/i.exec(raw);
    if (!match || /^(primary|foreign|unique|constraint|check)$/i.test(match[1])) return;
    const target = /REFERENCES (\w+)/i.exec(raw)?.[1];
    const key = /PRIMARY KEY/i.test(raw) ? ' PK' : target ? ' FK' : '';
    tables.get(table).push(`    ${match[2].toLowerCase()} ${match[1]}${key}`);
    if (target) links.push(`  ${target} ||--o{ ${table} : has`);
  };
  for (const [, table, body] of code.matchAll(/CREATE TABLE (\w+)\s*\(([\s\S]*?)\n\);/gi)) {
    tables.set(table, []);
    for (const raw of body.split(/,\s*\n/)) column(table, raw);
  }
  // Columns added by later migrations.
  for (const [, table, body] of code.matchAll(/ALTER TABLE (\w+)\s+([\s\S]*?);/gi)) {
    if (!tables.has(table)) continue;
    for (const raw of body.split(/,\s*\n/)) if (/^\s*ADD\s+COLUMN\s/i.test(raw)) column(table, raw);
  }
  const lines = ['erDiagram'];
  for (const [table, columns] of tables) lines.push(`  ${table} {`, ...columns, '  }');
  return [...lines, ...links].join('\n');
}

function index(dir, title, intro) {
  const rows = readdirSync(dir).filter((f) => /^[Q\d]\d+.*\.md$/.test(f)).sort().map((file) => {
    const text = readFileSync(`${dir}/${file}`, 'utf8');
    return `| ${/^Q?\d+/.exec(file)[0]} | [${/^# (.*)$/m.exec(text)[1]}](${file}) | ${/^status: (.*)$/m.exec(text)?.[1] ?? ''} |`;
  });
  writeFileSync(`${dir}/README.md`, `# ${title}\n\n${intro}\n\n| No. | Title | Status |\n| --- | --- | --- |\n${rows.join('\n')}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const migrations = 'timetable-app/src/main/resources/db/migration';
  const version = (f) => Number(/^V(\d+)/.exec(f)[1]);
  const sql = readdirSync(migrations).sort((a, b) => version(a) - version(b)).map((f) => readFileSync(`${migrations}/${f}`, 'utf8')).join('\n');
  writeFileSync('docs/architecture/database.md', `# Database\n\nGenerated from the Flyway migrations by \`tools/docs/generate.mjs\`. Do not edit.\n\n\`\`\`mermaid\n${erDiagram(sql)}\n\`\`\`\n`);
  index('docs/decisions', 'Architecture decisions', 'One record per decision (MADR).');
  index('docs/quality', 'Quality targets', [
    'One record per target: MADR with a measurable scenario.',
    '',
    'Checked on the running system by the alert rules (`monitoring/prometheus/rules/timetable.rules.yml`, #317):',
    '`SlowAnswers` fires above the 2 s of Q005, `PlanningTooLong` above 70 minutes: the 3600 s the contract allows a run, plus reserve.',
    'The other limits and the instruction of every alert are in [`docs/operations/alerts.md`](../operations/alerts.md).',
    '',
    'Measured under load by `node tools/load/load.mjs` (#320, [Q008](Q008-load.md)): k6 scenarios against the local',
    'containers, with requests per second, answer times, errors and the first bottleneck from Prometheus in each report.',
  ].join('\n'));
}
