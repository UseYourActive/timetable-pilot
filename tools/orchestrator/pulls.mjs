// Reads all open PRs with a few GraphQL questions. Asked one by one over REST, each PR cost six requests; with 28 open
// PRs the orchestrator alone used up the 5,000 requests an hour that it shares with the agents. GraphQL has its own limit.
import { graphql } from './gh.mjs';

/** So many PRs per question; GitHub limits the time of one. */
const BATCH = 10;

const FIELDS = `number headRefOid headRefName mergeable createdAt updatedAt
  files(first: 100) { pageInfo { hasNextPage } nodes { path } }
  commits(last: 1) { nodes { commit { oid parents(first: 2) { totalCount } statusCheckRollup { contexts(first: 100) {
    pageInfo { hasNextPage }
    nodes { __typename ... on CheckRun { databaseId name status conclusion } ... on StatusContext { context state createdAt description targetUrl } }
  } } } } }`;

/** The question for some PRs ({ number, branch }): each PR, and how far its branch is behind main. */
export function question(pulls) {
  const behind = pulls.map((p) => `b${p.number}: compare(headRef: ${JSON.stringify(p.branch)}) { behindBy }`);
  return `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) {
  ref(qualifiedName: "refs/heads/main") { ${behind.join('\n')} }
  ${pulls.map((p) => `p${p.number}: pullRequest(number: ${p.number}) { ${FIELDS} }`).join('\n')}
} }`;
}

/** A commit status as REST gives it, with only the fields that both ways of reading have. */
export const statusOf = ({ context, state, created_at, description, target_url }) => ({
  context, state, created_at, description: description ?? null, target_url: target_url ?? null,
});

/** One PR of the answer in the words of REST, or null when the answer does not hold all of it. */
export function fromAnswer(repository, number) {
  const pr = repository?.[`p${number}`];
  const behind = repository?.ref?.[`b${number}`]?.behindBy;
  const commit = pr?.commits.nodes[0]?.commit;
  if (!commit || behind === undefined || commit.oid !== pr.headRefOid) return null;
  const contexts = commit.statusCheckRollup?.contexts;
  if (pr.files.pageInfo.hasNextPage || contexts?.pageInfo.hasNextPage) return null;
  const nodes = contexts?.nodes ?? [];
  return {
    number, sha: pr.headRefOid, branch: pr.headRefName,
    files: pr.files.nodes.map((f) => f.path),
    conflicting: pr.mergeable === 'CONFLICTING',
    createdAt: Date.parse(pr.createdAt),
    updatedAt: Date.parse(pr.updatedAt),
    behind: behind > 0,
    runs: nodes.filter((n) => n.__typename === 'CheckRun').map((n) => ({
      id: n.databaseId, name: n.name, status: n.status.toLowerCase(), conclusion: n.conclusion?.toLowerCase() ?? null,
    })),
    statuses: nodes.filter((n) => n.__typename === 'StatusContext').map((n) => statusOf({
      context: n.context, state: n.state.toLowerCase(), created_at: n.createdAt, description: n.description, target_url: n.targetUrl,
    })),
    mergeCommit: commit.parents.totalCount > 1,
  };
}

/** The PRs by number. One that could not be read this way is missing; the caller asks for it over REST. */
export async function readPulls(pulls, ask = graphql) {
  const found = new Map();
  const batches = Array.from({ length: Math.ceil(pulls.length / BATCH) }, (_, i) => pulls.slice(i * BATCH, (i + 1) * BATCH));
  await Promise.all(batches.map(async (batch) => {
    try {
      const { repository } = await ask(question(batch));
      for (const { number } of batch) {
        const pr = fromAnswer(repository, number);
        if (pr) found.set(number, pr);
      }
    } catch (error) {
      console.log(`::warning::PRs ${batch.map((p) => `#${p.number}`).join(', ')} are read one by one: ${error.message}`);
    }
  }));
  return found;
}
