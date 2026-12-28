// Checks the roles in agents/roles: the agreed sections, the tools and MCP servers the workflow gives
// them, and that they do not repeat AGENTS.md, a playbook or the prompt; and that the table of MCP files in docs/agents/README.md, "Roles", is right.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildPrompt, modeOf, REVIEWERS } from '../orchestrator/run-result.mjs';

export const SECTIONS = ['Goal', 'Read first', 'How you work', 'Finished when', 'Never', 'Result'];
export const REVIEW_SECTIONS = ['Approve when', 'A real problem', 'A false alarm'];
/** A reviewer reports a problem only after confirming it; its role must say so. */
export const CONFIRMS = /(before you report a problem|report a problem only after)[^.]*\b(confirm|saw|checked|trace)/i;
/** Roles that run in another workflow than agent.yml. */
const WORKFLOW = { 'dependency-analyst': '.github/workflows/dependency-analysis.yml' };
const MIN_WORDS = 8;

export function parse(text) {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!match) return null;
  const meta = Object.fromEntries(match[1].split('\n').map((l) => l.split(/:\s*/, 2)).filter((p) => p.length === 2));
  const list = (v) => (v && v !== 'none' ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);
  const headings = [...match[2].matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());
  return { meta, tools: list(meta.tools), mcp: meta.mcp === undefined ? null : list(meta.mcp), headings, body: match[2] };
}

/** Tools a workflow allows (`tools: A,B` of the agent step) and the MCP file per role from its `case`. */
export function workflowOf(yaml) {
  const tools = [...yaml.matchAll(/^\s*tools:\s*(\S+)\s*$/gm)].map((m) => m[1].split(','));
  const allowed = tools.length ? tools.reduce((a, b) => a.filter((x) => b.includes(x))) : [];
  const cases = [];
  for (const m of yaml.matchAll(/^\s*([\w|*-]+)\)\s*file=(\w+)\s*;;/gm)) cases.push({ roles: m[1].split('|'), file: m[2] });
  const mcpFile = (role) => (cases.find((c) => c.roles.includes(role)) ?? cases.find((c) => c.roles.includes('*')))?.file ?? null;
  return { allowed, mcpFile };
}

const words = (s) => s.toLowerCase().replace(/[`*_]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Sentences of at least eight words from the given texts, normalised. */
export function sentences(text) {
  return text.split(/(?<=[.!?:])\s+|\n+/).map(words).filter((s) => s.split(' ').length >= MIN_WORDS);
}

/** Problems of one role; `ctx` holds the workflow facts, the MCP servers per file and the shared sentences. */
export function problems(name, text, ctx) {
  const out = [];
  const role = parse(text);
  if (!role) return [`${name}: no front matter`];
  if (role.meta.name !== name) out.push(`${name}: name in front matter is ${role.meta.name}`);
  if (!role.meta.description) out.push(`${name}: no description`);
  const want = [...SECTIONS];
  if (REVIEWERS.includes(name)) want.splice(want.indexOf('Never'), 0, ...REVIEW_SECTIONS);
  const present = role.headings.filter((h) => want.includes(h));
  for (const s of want) if (!role.headings.includes(s)) out.push(`${name}: section "${s}" missing`);
  if (present.join('|') !== want.filter((s) => present.includes(s)).join('|')) out.push(`${name}: sections out of order (${want.join(', ')})`);
  if (REVIEWERS.includes(name) && !CONFIRMS.test(role.body)) out.push(`${name}: does not say that a problem is confirmed before it is reported`);

  const wf = ctx.workflows[WORKFLOW[name] ?? '.github/workflows/agent.yml'];
  for (const t of role.tools) if (!wf.allowed.includes(t)) out.push(`${name}: tool ${t} is not allowed in the workflow`);
  if (role.mcp === null) out.push(`${name}: no "mcp:" line`);
  else {
    const file = WORKFLOW[name] ? null : wf.mcpFile(name);
    const servers = file ? ctx.mcp[file] ?? [`<missing agents/mcp/${file}.json>`] : [];
    if ([...servers].sort().join(',') !== [...role.mcp].sort().join(','))
      out.push(`${name}: mcp says ${role.mcp.join(', ') || 'none'}, the workflow gives ${servers.join(', ') || 'none'}`);
  }

  for (const s of sentences(role.body)) if (ctx.shared.has(s)) out.push(`${name}: repeats "${s}"`);
  return out;
}

/** Rows of the table of MCP files in the section "Roles" of docs/agents/README.md. */
export function mcpTable(readme) {
  const section = readme.replaceAll('\r\n', '\n').split(/^## /m).find((s) => s.startsWith('Roles\n')) ?? '';
  const list = (cell) => cell.split(',').map((x) => x.trim()).filter((x) => x && x !== 'none');
  return [...section.matchAll(/^\| `([\w-]+)\.json` \|([^|\n]*)\|([^|\n]*)\|[ \t]*$/gm)]
    .map((m) => ({ file: m[1], servers: list(m[2]), roles: list(m[3]) }));
}

/**
 * Differences between that table and the truth: the servers per file of agents/mcp, and the file agent.yml gives each role.
 * @param {string} readme text of docs/agents/README.md
 * @param {Record<string, string[]>} mcp servers per file, without `.json`
 * @param {string[]} roles roles that agent.yml runs
 * @param {(role: string) => string | null} mcpFile from `workflowOf`
 */
export function tableProblems(readme, mcp, roles, mcpFile) {
  const rows = mcpTable(readme);
  const out = [];
  const compare = (file, what, has, want) => {
    if ([...has].sort().join(',') !== [...want].sort().join(','))
      out.push(`table of MCP files: ${file}.json has the ${what} ${has.join(', ') || 'none'} instead of ${want.join(', ') || 'none'}`);
  };
  for (const file of Object.keys(mcp)) {
    const count = rows.filter((r) => r.file === file).length;
    if (count !== 1) out.push(`table of MCP files: ${file}.json ${count ? `is there ${count} times` : 'is missing'}`);
  }
  for (const { file, servers, roles: named } of rows) {
    if (!mcp[file]) {
      out.push(`table of MCP files: agents/mcp/${file}.json does not exist`);
      continue;
    }
    compare(file, 'servers', servers, mcp[file]);
    compare(file, 'roles', named, roles.filter((r) => mcpFile(r) === file));
  }
  return out;
}

/** Every sentence of AGENTS.md, the playbooks and the prompts of every role. */
export function sharedSentences(root, roles) {
  const texts = [readFileSync(join(root, 'AGENTS.md'), 'utf8')];
  const dir = join(root, 'agents/playbooks');
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.md'))) texts.push(readFileSync(join(dir, f), 'utf8'));
  for (const role of roles) {
    const reason = { review: 'review-needed', tickets: 'idea', judge: 'judge' }[modeOf(role)] ?? 'start';
    texts.push(buildPrompt({ role, reason, pr: 1 }));
  }
  return new Set(texts.flatMap(sentences));
}

export function checkAll(root) {
  const dir = join(root, 'agents/roles');
  const files = readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
  const roles = files.map((f) => f.slice(0, -3));
  const workflows = {};
  for (const w of ['.github/workflows/agent.yml', ...Object.values(WORKFLOW)]) workflows[w] = workflowOf(readFileSync(join(root, w), 'utf8'));
  const mcp = {};
  for (const f of readdirSync(join(root, 'agents/mcp')).filter((f) => f.endsWith('.json'))) {
    mcp[f.slice(0, -5)] = Object.keys(JSON.parse(readFileSync(join(root, 'agents/mcp', f), 'utf8')).mcpServers ?? {});
  }
  const ctx = { workflows, mcp, shared: sharedSentences(root, roles) };
  const found = roles.flatMap((r) => problems(r, readFileSync(join(dir, `${r}.md`), 'utf8'), ctx));
  found.push(...tableProblems(readFileSync(join(root, 'docs/agents/README.md'), 'utf8'), mcp,
    roles.filter((r) => !WORKFLOW[r]), workflows['.github/workflows/agent.yml'].mcpFile));
  return { roles, problems: found, exists: existsSync(dir) };
}
