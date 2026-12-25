// Prints the agent runs of the last days per role, as a Markdown table: `node tools/orchestrator/run-stats.mjs [days] [--json]`.
// Needs GITHUB_REPOSITORY (or an `origin` remote) and, for a private repository, GH_TOKEN with read access.
import { formatSummary, summarise } from './run-record.mjs';
import { loadRecords } from './run-store.mjs';

const args = process.argv.slice(2);
const days = Number(args.find((a) => /^\d+$/.test(a))) || 7;
const now = new Date();
const since = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
const rows = summarise(loadRecords({ since }), { now, days });
console.log(args.includes('--json') ? JSON.stringify(rows, null, 2) : formatSummary(rows, { days }));
