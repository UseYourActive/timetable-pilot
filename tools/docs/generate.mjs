// Generates docs pages from the code: the database diagram and the ADR/QDR indexes.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function erDiagram(sql) {
  const lines = ['erDiagram'];
  const links = [];
  for (const [, table, body] of sql.replace(/--.*$/gm, '').matchAll(/CREATE TABLE (\w+)\s*\(([\s\S]*?)\n\);/gi)) {
    lines.push(`  ${table} {`);
    for (const raw of body.split(/,\s*\n/)) {
      const column = /^\s*(\w+)\s+(\w+)/.exec(raw);
      if (!column || /^(primary|foreign|unique|constraint|check)$/i.test(column[1])) continue;
      const target = /REFERENCES (\w+)/i.exec(raw)?.[1];
      const key = /PRIMARY KEY/i.test(raw) ? ' PK' : target ? ' FK' : '';
      lines.push(`    ${column[2].toLowerCase()} ${column[1]}${key}`);
      if (target) links.push(`  ${target} ||--o{ ${table} : has`);
    }
    lines.push('  }');
  }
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
  index('docs/quality', 'Quality targets', 'One record per target: MADR with a measurable scenario.');
}
