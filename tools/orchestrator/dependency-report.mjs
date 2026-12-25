// The fixed structure of a dependency ticket. The analyst fills in the parts; this file lays them out.
const text = { type: 'string', minLength: 1 };
const lines = { type: 'array', items: text };
const object = (properties) => ({ type: 'object', required: Object.keys(properties), properties });

export const ANALYSIS_SCHEMA = object({
  verdict: { enum: ['safe', 'needs-changes', 'reject'] },
  title: text,
  security: { type: 'boolean' },
  decision: text,
  dependencies: {
    type: 'array',
    minItems: 1,
    items: object({
      name: text, from: text, to: text,
      patchNotes: { ...lines, minItems: 1 },
      breaks: lines,
      usedHere: text,
      changes: lines,
      adopt: { type: 'array', items: object({ what: text, benefit: text, where: text, worthIt: { type: 'boolean' } }) },
    }),
  },
});

/** Upstream names and numbers must not notify strangers or link to our own tickets. */
export const inert = (value) => value
  .split(/(`[^`]*`|\]\([^)]*\)|https?:\/\/\S+)/)
  .map((part, i) => (i % 2 ? part : part.replace(/@(?=\w)/g, '@\u200b').replace(/#(?=\d)/g, '#\u200b')))
  .join('');

const list = (items, none) => (items.length ? items.map((x) => `- ${inert(x)}`).join('\n') : none);

export function reportBody({ verdict, decision, dependencies }, next) {
  const label = { safe: 'Update', 'needs-changes': 'Update, with changes', reject: 'Do not update' }[verdict];
  return [
    `## Decision: ${label}\n${inert(decision)}`,
    `| Dependency | From | To |\n| --- | --- | --- |\n${dependencies.map((x) => `| \`${x.name}\` | ${x.from} | ${x.to} |`).join('\n')}`,
    ...dependencies.map((x) => [
      `## \`${x.name}\` ${x.from} → ${x.to}`,
      `### Patch notes\n${list(x.patchNotes)}`,
      `### What breaks\n${list(x.breaks, 'Nothing for this project.')}`,
      `### Where we use it\n${inert(x.usedHere)}`,
      `### What must change\n${list(x.changes, 'Nothing.')}`,
      `### What we could adopt\n${list(x.adopt.map((a) => `**${a.what}** (${a.worthIt ? 'worth doing' : 'not now'}): ${a.benefit} Where: ${a.where}`), 'Nothing useful for this project.')}`,
    ].join('\n\n')),
    `## Next\n${next}`,
  ].join('\n\n');
}

/** New features worth using; each becomes an idea that the ticket writer turns into a ticket. */
export function ideas({ verdict, dependencies }, ticket) {
  const rejected = verdict === 'reject'; // the analyst may still recommend something else, such as a security patch
  const needs = rejected
    ? `The update in #${ticket} was rejected, so this must work without it.`
    : `The update in #${ticket} must be merged first. Tickets made from this idea need the line \`Depends on: #${ticket}\`.`;
  return dependencies.flatMap((x) => x.adopt.filter((a) => a.worthIt).map((a) => ({
    title: `Use ${a.what} (${rejected ? x.name : `${x.name} ${x.to}`})`.slice(0, 200),
    labels: ['idea'],
    body: `## Idea\nUse ${inert(a.what)}, found while analysing \`${x.name}\` ${x.to}.\n\n## Benefit\n${inert(a.benefit)}\n\n## Where\n${inert(a.where)}\n\n## Needs\n${needs}`,
  }))).slice(0, 2);
}
