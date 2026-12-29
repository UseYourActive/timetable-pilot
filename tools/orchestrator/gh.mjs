// Thin GitHub access for the orchestrator tools. GH_TOKEN and GITHUB_REPOSITORY come from Actions.
const API = 'https://api.github.com';
export const REPO = process.env.GITHUB_REPOSITORY;

export async function api(path, { method = 'GET', body, allow = [] } = {}) {
  const response = await fetch(`${API}${path.replace('{repo}', `repos/${REPO}`)}`, {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${process.env.GH_TOKEN}`,
      'x-github-api-version': '2022-11-28',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (allow.includes(response.status)) return null;
  if (!response.ok) {
    throw Object.assign(new Error(`${method} ${path}: ${response.status} ${await response.text()}`), { status: response.status });
  }
  return response.status === 204 ? null : response.json();
}

/** A GraphQL question about the repository ($owner, $name). It has a limit of its own, apart from the other requests. */
export async function graphql(query) {
  const [owner, name] = REPO.split('/');
  const { data, errors } = await api('/graphql', { method: 'POST', body: { query, variables: { owner, name } } });
  if (!data?.repository) throw new Error(errors?.map((e) => e.message).join('; ') || 'no answer');
  return data;
}

/** Every page of a list endpoint; `key` names the array inside object responses. */
export async function all(path, key) {
  const items = [];
  for (let page = 1; ; page++) {
    const data = await api(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
    const chunk = key ? data[key] : data;
    items.push(...chunk);
    if (chunk.length < 100) return items;
  }
}

export async function setLabels(issue, { add = [], remove = [] }) {
  for (const label of remove) {
    await api(`/{repo}/issues/${issue}/labels/${encodeURIComponent(label)}`, { method: 'DELETE', allow: [404] });
  }
  if (add.length) await api(`/{repo}/issues/${issue}/labels`, { method: 'POST', body: { labels: add } });
}
